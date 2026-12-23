# Operação inicial

Este roteiro prepara o MVP sem publicar credenciais no repositório.

## Termux

- Instale Node.js e OpenSSH pelo gerenciador de pacotes do Termux.
- No aparelho que pertence a você, configure o OpenSSH para escutar apenas em `127.0.0.1` na porta `8022`.
- Prefira autenticação SSH por chave pública e mantenha as permissões de `~/.ssh` restritas.
- Crie o arquivo `~/.config/ssh-openbridge/agent.json` com o JSON de uso único apresentado pelo painel.
- Restrinja as permissões do arquivo com `chmod 600`.
- Instale as dependências na pasta do projeto e inicie o agente com `npm run agent`.

O agente não abre uma porta pública no telefone. Ele faz uma conexão WSS de saída e só conecta aos destinos de loopback registrados em seu próprio arquivo local.

## Cliente CLI

Defina estas variáveis no aparelho/terminal cliente:

- `OPENBRIDGE_SUPABASE_URL`
- `OPENBRIDGE_SUPABASE_ANON_KEY`
- `OPENBRIDGE_RELAY_URL`

Autentique com `npm run cli -- login`. A sessão fica no diretório privado do usuário, com permissão `0600`. Depois use `npm run cli -- forward --device-id UUID_DO_DISPOSITIVO --target ssh --local-port 2222`.

O encaminhamento local fica restrito a `127.0.0.1`. Não mude o bind para `0.0.0.0` e não encaminhe a porta local publicamente.

## Verificação

- Acesse `/healthz` no endereço do Render e confirme que o serviço responde com `ok: true`.
- Confirme no painel que o dispositivo aparece como Online.
- No cliente, abra o forward e teste o SSH com a conta autorizada do Termux.
- Revogue o dispositivo no painel e confirme que o túnel cai.

Não marque o serviço como produção antes de testar reconexão, revogação, múltiplos streams, mudança entre Wi-Fi/rede móvel e reinício do serviço.
