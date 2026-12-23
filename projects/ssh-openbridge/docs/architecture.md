# Arquitetura e fluxo de conexão

## Fluxo

1. O usuário autentica no painel com Supabase Auth.
2. O painel chama o relay para listar, cadastrar ou revogar dispositivos.
3. O relay valida o JWT no Supabase Auth e encaminha a operação à Edge Function de controle.
4. A Edge Function verifica o usuário, aplica o limite de dispositivos, gera um token aleatório e armazena somente SHA-256 no banco.
5. O agente recebe sua configuração uma única vez e abre WSS de saída para `/v1/agent/{deviceId}`.
6. O relay envia o ID e o token do agente à Edge Function de validação; somente um token ativo e válido permite a conexão.
7. O cliente autentica no Supabase e abre WSS em `/v1/tunnel/{deviceId}/{target}`.
8. O relay pede à Edge Function de controle que confirme propriedade e destino permitido, verifica que o agente está online e associa um fluxo TCP.
9. O agente traduz o nome lógico do alvo para um endereço de loopback definido localmente e abre a conexão TCP local.
10. Os dados TCP são encaminhados em frames binários WebSocket com um identificador de fluxo de 32 bits.

## Limites de confiança

- **Browser:** contém somente URL Supabase, chave publicável e URL do relay.
- **Relay Render:** mantém conexões WebSocket ativas e encaminha operações às Edge Functions; não armazena chave secreta do Supabase.
- **Edge Functions:** executam operações privilegiadas usando credenciais injetadas pelo runtime do Supabase. A função de controle exige JWT de usuário; a função de autenticação de agente valida um token aleatório de alta entropia.
- **Agente:** guarda o token do dispositivo e uma lista local de destinos permitidos.
- **Cliente CLI:** guarda sua sessão Supabase em arquivo com permissão `0600`.
- **OpenSSH:** continua responsável por autenticação SSH, chaves e permissões do usuário Termux.

## Mensagens

Controle usa JSON: `open`, `ready`, `error` e `close`.
Dados TCP usam frame binário: 4 bytes de stream ID big-endian + payload original.

O servidor aceita apenas os nomes de destino registrados para o dispositivo. O agente não recebe host ou porta vindos do cliente; usa exclusivamente o mapa local em `agent.json`.

## Operação

- Render Web Service recebe WebSocket e HTTP no mesmo serviço.
- O agente envia heartbeats; o relay encerra sockets sem heartbeat.
- Após interrupção, o agente reconecta com backoff exponencial e jitter.
- Um deploy pode encerrar conexões ativas; os clientes precisam reconectar.
- Supabase guarda metadados; o mapa de conexões ativas fica em memória no relay. O MVP deve começar com uma única instância Render.
- A tabela tem RLS ativo e nenhum acesso direto para `anon` ou `authenticated`; as Edge Functions executam operações de servidor.
