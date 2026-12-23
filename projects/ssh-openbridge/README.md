# SSH OpenBridge — Apollo Ink

SSH OpenBridge conecta o Termux a um relay remoto usando uma conexão de saída autenticada. O tráfego TCP é encaminhado por WebSocket com TLS, sem abrir uma porta de entrada no telefone.

> Estado: fluxo de pareamento automático implementado e funções Supabase publicadas. O teste integrado do relay cobre a criação do código, o resgate único e o túnel TCP simulado. Ainda falta validar um pareamento real no aparelho e o deploy mais recente dos serviços.

## Arquitetura

- **Vercel:** painel web estático e autenticação de usuário.
- **Render Web Service:** API HTTP e relay WebSocket persistente.
- **Supabase Auth:** autentica os usuários do painel.
- **Supabase Edge Functions:** emite códigos de pareamento para usuários autenticados e troca códigos válidos por credenciais individuais de agente.
- **Supabase Database:** guarda cadastro do dispositivo, hash SHA-256 do token e os hashes dos códigos temporários.
- **Termux:** executa o agente de saída e conecta somente a destinos locais configurados no próprio aparelho.
- **Cliente OpenBridge:** abre um listener TCP apenas em `127.0.0.1`; o cliente SSH normal usa esse listener.

O Render e o navegador usam somente a chave publicável do Supabase. A credencial administrativa permanece dentro das Edge Functions. Chaves SSH privadas nunca passam pelo relay.

## Pareamento automático

1. O usuário entra na própria conta no painel Apollo Ink.
2. Informa o nome do dispositivo e solicita um comando de vinculação.
3. A Edge Function gera um segredo aleatório de 256 bits. Apenas seu SHA-256 fica no banco; o código vale cinco minutos e reserva uma vaga de dispositivo.
4. O painel mostra um comando individual:
   `curl -fsSL <instalador> | bash -s -- --pair-code '<código-temporário>'`
5. O Termux baixa o instalador público, instala Node.js/OpenSSH/cURL, resgata o código no endpoint do relay e recebe uma credencial própria do dispositivo.
6. O código é consumido atomicamente e não pode ser reutilizado. O agente grava a configuração em `$HOME/.config/ssh-openbridge/agent.json` com permissão `0600` e inicia em segundo plano.

O instalador público não contém ID de usuário, ID de dispositivo ou token de agente. O código de pareamento é uma credencial temporária: não publique nem compartilhe o comando e gere outro se ele expirar.

## Supabase

O projeto usa `public.ssh_openbridge_devices` e `public.ssh_openbridge_pairings`, ambas com RLS habilitado e sem acesso direto de `anon`/ `authenticated`. O token de agente e o código de pareamento são armazenados somente como hashes SHA-256.

- `ssh-openbridge-control`: exige JWT de usuário (`verify_jwt=true)); lista/revoga dispositivos e cria códigos de pareamento.
- `ssh-openbridge-agent-auth`: não exige JWT (`verify_jwt=false)), pois é usado pelo agente; valida credenciais existentes e resgata códigos temporários.
- Funções SQL de pareamento: `SECURITY INVOKER`, com execução concedida somente a `service_role`; operações de consumo e criação de dispositivo são transacionais.

## Render

Raiz `projects/ssh-openbridge`, build `npm install --omit=dev`, start `npm start`. Variáveis:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `DASHBOARD_ORIGINS`

`MAX_STREAMS_PER_DEVICE` é opcional e assume 4. O plano Free do Render pode suspender quando estiver ocioso, encerrando conexões até a próxima reconexão.

Rotas principais:
- `POST /v1/pairings`: autenticada; gera código temporário.
- `POST /v1/pair`: pública, protegida pelo código de uso único; resgata e retorna a credencial do agente.
- `GET /v1/devices`, `DELETE /v1/devices/:id`: gestão autenticada.
- `/v1/agent/:id` e `/v1/tunnel/:id/:target`: WebSockets de agente e túnel.

## Vercel

Raiz `projects/ssh-openbridge/dashboard`; build `npm run build`; variáveis:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `RELAY_URL`

O painel estático não contém credenciais administrativas.

## Agente no Termux

O agente precisa de Node.js 20 ou superior. A configuração fica em `$HOME/.config/ssh-openbridge/agent.json` com permissão `0600`. O alvo SSH padrão é `127.0.0.1:8022`. O OpenSSH do Termux deve escutar somente em loopback. O agente reconecta automaticamente quando a rede cai e não aceita hosts arbitrários enviados pelo relay.

## Testes

Na pasta `projects/ssh-openbridge`:

```sh
npm install
npm run check
npm test
```

O teste integrado simula Supabase e valida login, criação/resgate de código único, rejeição de replay, conexão do agente, ida e volta TCP e revogação. Ele não substitui o teste com o Supabase real e o aparelho.

## Segurança e limitações

- Códigos temporários com 256 bits de entropia, validade de cinco minutos e uso único.
- Banco guarda somente SHA-256 do código e do token do agente.
- Credencial individual pode ser revogada; a revogação fecha a conexão ativa.
- Autorização verifica propriedade do dispositivo e destino permitido.
- O agente conecta somente a hosts de loopback configurados localmente.
- O cliente escuta somente em loopback; chave SSH privada nunca passa pelo relay.
- Conexões ativas ficam em memória no relay; o MVP deve usar uma única instância Render.
- Deploys e suspensões do Render interrompem conexões ativas; o agente tenta reconectar.
- Falta teste real no S23+ e revisão independente de segurança.
