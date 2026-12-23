# SSH OpenBridge — Apollo Ink

SSH OpenBridge conecta o Termux a um relay remoto usando uma conexão de saída autenticada. O tráfego TCP é encaminhado por WebSocket com TLS, sem abrir uma porta de entrada no telefone.

> Estado: infraestrutura inicial publicada; integração das funções Supabase e testes de ponta a ponta em andamento. Ainda não considere a conexão Termux pronta até o teste real com o agente no aparelho.

## Arquitetura

- **Vercel:** painel web estático.
- **Render Web Service:** relay HTTP/WebSocket persistente.
- **Supabase Auth:** autentica os usuários.
- **Supabase Edge Functions:** cadastra, lista e revoga dispositivos; valida os tokens de agente; faz verificações de propriedade e autorização de túnel.
- **Supabase Database:** guarda o cadastro, hash SHA-256 do token do agente, destinos permitidos e último contato.
- **Termux:** executa o agente de saída e só conecta a destinos locais definidos no próprio aparelho.
- **Cliente OpenBridge:** abre um listener TCP apenas em `127.0.0.1`; o cliente SSH normal usa esse listener.

**O Render não precisa de chave secreta do Supabase.** As operações privilegiadas ficam nas Edge Functions hospedadas pelo Supabase, que usam o contexto privilegiado fornecido pelo runtime. O navegador e o relay usam somente a chave publicável e o JWT de usuário. A chave privada SSH nunca passa pelo relay.

## Estrutura

```
projects/ssh-openbridge/
  agent/                 # agente de saída para Termux / Node.js
  cli/                   # cliente local de encaminhamento TCP
  dashboard/             # painel estático para Vercel
  docs/                  # arquitetura e configuração
  relay/                 # API HTTP + relay WebSocket para Render
  supabase/
    schema.sql
    functions/
      ssh-openbridge-control/index.ts
      ssh-openbridge-agent-auth/index.ts
  render.yaml
  package.json
```

## Configuração dos serviços

### Supabase

O projeto usa a tabela `public.ssh_openbridge_devices`, com RLS habilitado e sem acesso direto concedido a `anon` ou `authenticated`. As Edge Functions fazem as operações de servidor:

- `ssh-openbridge-control`: exige JWT de usuário (`verify_jwt=true)); implementa listagem, criação, autorização de túnel e revogação.
- `ssh-openbridge-agent-auth`: valida o token de 256 bits do agente (`verify_jwt=false)); o token bruto nunca é armazenado, somente SHA-256.

As fontes ficam em `supabase/functions/`. O runtime injeta suas credenciais privilegiadas; nenhuma chave secreta precisa ser copiada para Render, Vercel, Termux ou GitHub.

### Render

O Web Service usa a raiz `projects/ssh-openbridge`, executa `npm install --omit=dev` e `npm start`. Variáveis necessárias:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `DASHBOARD_ORIGINS` — origens completas separadas por vírgula.

`MAX_STREAMS_PER_DEVICE` é opcional e assume 4 por padrão. O limite de 10 dispositivos por usuário é validado na Edge Function do Supabase.

O plano Free pode suspender o serviço quando estiver ocioso. Para disponibilidade contínua, escolha posteriormente um plano que não suspenda o serviço; isso pode gerar cobrança.

### Vercel

O projeto do painel usa a raiz `projects/ssh-openbridge/dashboard` e as variáveis:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `RELAY_URL` — URL HTTPS pública do Render, sem barra final.

O painel é estático e não contém credenciais privilegiadas.

## Agente no Termux

Depois de cadastrar um dispositivo no painel, a configuração do agente é apresentada uma única vez. Ela inclui um token de dispositivo; trate esse token como uma senha.

O agente precisa de Node.js 20 ou superior. A configuração fica em `$HOME/.config/ssh-openbridge/agent.json`, com permissão `600`. O alvo SSH padrão é `127.0.0.1:8022`. O OpenSSH do Termux deve escutar somente em loopback.

O agente reconecta automaticamente quando a rede cai. Ele não aceita hosts arbitrários enviados pelo relay: usa somente destinos definidos localmente no arquivo de configuração.

## Instalação guiada no Termux

Quando o dispositivo estiver cadastrado no painel e você tiver o ID e o token de uso único, o instalador poderá ser iniciado com um único comando:

```sh
curl -fsSL https://raw.githubusercontent.com/brawlstarsarthurgg415-byte/apollo-ink/feature/ssh-openbridge/projects/ssh-openbridge/scripts/termux-install.sh | bash
```

O script instala as dependências, baixa somente o agente, pede o ID e o token (com o token oculto), grava `agent.json` com permissão `0600` e inicia o processo em segundo plano. Ele não cria senha SSH nem altera as chaves do usuário. O serviço SSH local precisa estar ativo em `127.0.0.1:8022`; essa parte será validada separadamente antes do primeiro túnel.

## Cliente e conexão SSH

O cliente CLI autentica por Supabase Auth e guarda a sessão local com permissão restrita. O comando `forward` abre uma porta em `127.0.0.1`; o OpenSSH conecta a essa porta. O listener não deve ser exposto na rede pública.

## Testes

Na pasta `projects/ssh-openbridge`:

```sh
npm install
npm run check
npm test
```

O teste automatizado usa um Supabase simulado e valida autenticação, criação de dispositivo, conexão WebSocket, ida e volta TCP e revogação. Ele não substitui o teste com o Supabase real, rede móvel/Wi-Fi e o Termux do aparelho.

## Segurança e limitações

- TLS obrigatório para relay remoto (`wss://`).
- Tokens de agente aleatórios de 256 bits; o banco armazena somente SHA-256.
- O token bruto do agente é mostrado somente durante a criação.
- Revogação invalida o token no banco e fecha a conexão ativa no relay.
- Autorização do túnel verifica o dono do dispositivo e o destino permitido.
- O agente conecta somente a hosts de loopback configurados localmente.
- Chaves SSH privadas nunca passam pelo relay.
- O cliente escuta somente em loopback.
- A lista de conexões ativas fica em memória no relay; o MVP deve usar uma única instância Render.
- Deploys e suspensões do Render encerram conexões ativas; os clientes precisam reconectar.
- Ainda faltam teste real no S23+, limites contra abuso por IP e revisão independente de segurança.
