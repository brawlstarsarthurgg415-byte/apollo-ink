# Arquitetura e fluxo de conexão

## Fluxo

1. O usuário autentica no painel com Supabase Auth.
2. O painel solicita ao relay a criação de um dispositivo.
3. O relay gera um token aleatório, armazena somente SHA-256 no Supabase e devolve o token uma única vez.
4. O usuário grava o JSON no Termux com permissão `600`.
5. O agente inicia uma conexão WSS de saída para `/v1/agent/{deviceId}`.
6. O cliente autentica no Supabase e abre WSS em `/v1/tunnel/{deviceId}/{target}`.
7. O relay verifica a propriedade do dispositivo, confirma que o agente está online e associa um fluxo TCP ao agente.
8. O agente traduz o nome lógico do alvo para um endereço de loopback definido localmente e abre a conexão TCP local.
9. Os dados TCP são encaminhados em frames binários WebSocket com um identificador de fluxo de 32 bits.

## Limites de confiança

- **Browser:** contém somente URL Supabase, chave publicável e URL do relay.
- **Relay:** contém a chave privilegiada do Supabase. Deve ser tratado como servidor confiável.
- **Agente:** guarda o token de dispositivo e uma lista local de destinos permitidos.
- **Cliente CLI:** guarda sua sessão Supabase em arquivo com permissão `0600`.
- **OpenSSH:** continua responsável por autenticação SSH, chaves e permissões do usuário Termux.

## Mensagens

Controle usa JSON: `open`, `ready`, `error` e `close`.
Dados TCP usam frame binário: 4 bytes de stream ID big-endian + payload original.

O servidor aceita apenas os nomes de destino registrados para o dispositivo. O agente não recebe host ou porta vindos do cliente; ele usa exclusivamente o mapa local em `agent.json`.

## Operação

- Render Web Service recebe WebSocket e HTTP no mesmo serviço.
- O agente manda heartbeats; o relay encerra sockets sem heartbeat.
- Após interrupção, o agente reconecta com backoff exponencial e jitter.
- Um deploy pode encerrar conexões ativas; os clientes precisam reconectar.
- Supabase guarda metadados; o mapa de conexões ativas fica em memória no relay. Isso significa que o MVP deve começar com uma única instância Render.
- O esquema fica no schema `public`, com RLS ativo e privilégios revogados para `anon` e `authenticated`. Somente o servidor usa a chave service_role.
