# SSH OpenBridge — Apollo Ink

SSH OpenBridge conecta um aparelho Android com Termux a um relay na nuvem usando uma conexão **de saída** autenticada. O tráfego SSH é encaminhado por WebSocket com TLS, sem abrir uma porta de entrada no telefone.

> Estado: MVP inicial em desenvolvimento. O repositório contém o relay, agente Termux, cliente local, painel e esquema Supabase. Ainda é necessário configurar as contas/projetos externos e testar o fluxo em dois aparelhos antes de considerar o serviço pronto para uso.

## Arquitetura

- **Vercel:** hospeda o painel web estático.
- **Render Web Service:** recebe conexões WebSocket TLS do agente e do cliente. É um Web Service, não Background Worker, pois precisa aceitar conexões WebSocket de entrada.
- **Supabase Auth:** autentica as contas.
- **Supabase Database:** guarda cadastro dos dispositivos, hash do token do agente e último heartbeat.
- **Termux:** executa o agente, que só pode conectar a alvos locais explicitamente configurados em `127.0.0.1` ou `::1`.
- **Cliente OpenBridge:** abre um listener apenas em `127.0.0.1` no computador/aparelho cliente. O SSH normal conecta a esse listener.

O relay não recebe nem armazena a chave privada SSH do usuário. A autenticação SSH continua sendo feita pelo próprio OpenSSH do Termux.

## Estrutura

```
projects/ssh-openbridge/
  agent/                 # agente de saída para Termux / Node.js
  cli/                   # cliente local para encaminhar TCP via WebSocket
  dashboard/             # painel estático para Vercel
  docs/                  # arquitetura e configuração
  relay/                 # API HTTP + relay WebSocket para Render
  supabase/schema.sql    # esquema protegido do banco
  render.yaml            # blueprint de teste do Render
  package.json
  .env.example
```

## Pré-requisitos

- Node.js 20 ou superior no Termux e no computador cliente.
- OpenSSH instalado e configurado no Termux, ouvindo apenas localmente na porta escolhida (o padrão do Termux costuma ser `8022`).
- Projetos próprios no Supabase, Render e Vercel.
- Um domínio/origem do painel para preencher `DASHBOARD_ORIGINS`.

## Configuração dos serviços

### 1. Supabase

1. Crie um projeto Supabase.
2. Abra o SQL Editor e execute o conteúdo de [supabase/schema.sql](supabase/schema.sql).
3. Em Project Settings → API, copie a URL, a chave publicável (`sb_publishable_...`) e a chave secreta (`sb_secret_...`).
4. A tabela fica no schema `public`, mas o SQL revoga acesso de `anon` e `authenticated`, ativa RLS e concede acesso somente ao papel privilegiado do backend. **Nunca coloque a chave secreta no painel ou no GitHub.**
5. O Data API precisa ter o schema `public` exposto para o backend usar PostgREST. Se o projeto tiver desativado a exposição do schema, ajuste isso nas configurações da Data API; as permissões SQL continuam limitando o acesso.

### 2. Render

Crie um Web Service a partir deste repositório e configure o Root Directory como `projects/ssh-openbridge`. O blueprint `render.yaml` define a build e o health check.

Configure no Render, como variáveis secretas/de ambiente:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY` (ou a chave publicável compatível)
- `SUPABASE_SECRET_KEY` (somente no servidor)
- `DASHBOARD_ORIGINS` (origens completas separadas por vírgula, por exemplo `https://seu-painel.vercel.app`)

O plano Free serve apenas para teste e pode suspender o serviço quando estiver ocioso. Para manter o relay sempre disponível, será necessário escolher um plano que não suspenda o serviço; isso pode gerar cobrança. Nenhum serviço é criado ou contratado por este commit.

### 3. Vercel

Crie um projeto Vercel ligado ao mesmo repositório e defina o Root Directory como `projects/ssh-openbridge/dashboard`.

Variáveis do projeto:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `RELAY_URL` (URL HTTPS pública do Render, sem barra final)

O painel é estático. Não recebe nem contém a chave secreta do Supabase.

## Agente no Termux

Depois de cadastrar um dispositivo no painel, copie o JSON de configuração mostrado **uma única vez**. No Termux:

1. Crie o arquivo `$HOME/.config/ssh-openbridge/agent.json` com esse JSON.
2. Restrinja a permissão do arquivo: `chmod 600 $HOME/.config/ssh-openbridge/agent.json`.
3. Instale as dependências do projeto com `npm install`.
4. Inicie o agente: `npm run agent`.

O agente reconecta automaticamente com espera progressiva quando a rede cai. Ele nunca aceita do servidor um host arbitrário: o relay envia apenas o nome lógico do alvo e o agente resolve esse nome usando a lista local do arquivo de configuração. Configure o OpenSSH do Termux para escutar somente em loopback; por exemplo, inicie-o com `sshd -p 8022 -o ListenAddress=127.0.0.1`. Prefira autenticação por chave pública.

Exemplo de alvo padrão:

```json
{
  "ssh": { "host": "127.0.0.1", "port": 8022 }
}
```

## Cliente e conexão SSH

No aparelho cliente:

1. Defina `OPENBRIDGE_SUPABASE_URL` e `OPENBRIDGE_SUPABASE_PUBLISHABLE_KEY`.
2. Execute `npm run cli -- login` para autenticar e guardar a sessão em arquivo local com permissão restrita.
3. Execute `npm run cli -- forward --device-id ID_DO_DISPOSITIVO --target ssh --local-port 2222`.
4. Em outro terminal, conecte usando seu usuário Termux: `ssh -p 2222 USUARIO_TERMUX@127.0.0.1`.

O listener local é ligado somente a `127.0.0.1`; não exponha a porta encaminhada na rede pública.

## Testes locais

Na pasta `projects/ssh-openbridge`, execute `npm install`, `npm run check` e `npm test`. O teste de integração usa um Supabase simulado localmente e verifica o relay, o agente e a revogação sem credenciais reais.

## Segurança

- TLS obrigatório para relay remoto (`wss://`).
- Token de agente aleatório de 256 bits; o banco guarda somente SHA-256.
- Token de agente mostrado uma única vez pelo painel.
- Revogação do dispositivo fecha a conexão ativa e invalida o token.
- Conta proprietária verificada pelo Supabase Auth antes de acessar os dispositivos.
- O agente aceita apenas portas de loopback configuradas localmente.
- Chaves SSH privadas nunca passam pelo relay.
- O cliente escuta somente em loopback.
- Não habilite logs de cabeçalhos de autorização ou corpos com tokens.

## Limitações conhecidas do MVP

- Um dispositivo ativo por conexão de agente.
- O túnel é TCP sobre WebSocket, não um servidor SSH hospedado na nuvem.
- Reinícios ou manutenção do Render encerram conexões; agente e cliente precisam reconectar.
- O painel não é um terminal SSH. O cliente CLI abre o túnel e o OpenSSH faz a sessão.
- O teste local automatizado cobre o fluxo TCP básico sobre WebSocket; ainda faltam testes em rede móvel/Wi-Fi, limites de abuso por IP/conta, rotação de tokens e revisão independente de segurança.
- A disponibilidade contínua depende do plano e da operação do Render.

Consulte [docs/architecture.md](docs/architecture.md) antes de configurar a implantação.
