# Apollo Link · Central administrativa

Painel web privado, separado dos aplicativos Expo que já existem no repositório. Não presume que um app esteja conectado nem que um serviço esteja desligado.

## Recursos implementados

- Login pelo Supabase Auth, com verificação server-side da sessão em cada rota protegida.
- Sessão criptografada AES-256-GCM em cookie `__Host-`, HttpOnly, Secure e SameSite=Strict.
- Lista dinâmica dos diretórios em `apps/` e `projects/`; propostas de PR draft aparecem como rascunho, não como aplicativo pronto.
- Busca, cartões de projeto, nome de exibição e visibilidade administrativa persistidos no Supabase.
- Renomeação de pasta com análise de arquivos e referências, confirmação explícita, branch isolada e PR de rascunho.
- Histórico administrativo que não grava senhas, tokens ou cabeçalhos de autenticação.
- Limite persistente de 5 falhas em 15 minutos, com bloqueio de 30 minutos por fingerprint HMAC do IP.
- Segundo fator TOTP opcional, com modo obrigatório configurável.

## Abrir localmente para teste

Com Node.js 20+ e as variáveis de desenvolvimento em um arquivo local `.env.local` (ignorado pelo Git), rode na pasta `projects/admin-panel`:

```sh
npx vercel dev
```

O Vercel CLI executa a página e as rotas serverless no endereço local indicado pelo terminal. Não use dados reais em um ambiente compartilhado. Para acesso privado pela internet, use um projeto Vercel separado como descrito abaixo.

## Hospedagem na Vercel

Crie um projeto Vercel separado para este repositório:
- Repositório: `brawlstarsarthurgg415-byte/apollo-ink`
- Root Directory: `projects/admin-panel`
- Framework: Other / static + Node.js Functions
- Build Command: vazio
- Node.js: 20 ou superior

Não altere o projeto Vercel que atualmente hospeda o OpenBridge para apontá-lo a esta pasta. Não há deploy criado por esta implementação.

## Variáveis privadas no Vercel

Configure em **Project Settings → Environment Variables**, apenas para Server-side Functions:

- `SUPABASE_URL`: URL do projeto Supabase selecionado.
- `SUPABASE_ANON_KEY`: chave publicável do mesmo projeto.
- `SUPABASE_SERVICE_ROLE_KEY`: chave de serviço, somente server-side.
- `APOLLO_ADMIN_EMAIL`: único e-mail autorizado.
- `APOLLO_SESSION_KEY`: gere com `openssl rand -base64 32`; deve decodificar para exatamente 32 bytes.
- `GITHUB_TOKEN`: token fine-grained limitado ao repositório, com **Contents: Read and write**, **Pull requests: Read and write**, **Metadata: Read-only**.
- `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BASE_BRANCH`: opcionais; padrão do repositório Apollo Ink e branch `main`.
- `REQUIRE_MFA=true`: opcional; exige fator TOTP verificado no Supabase.
- `VERCEL_TOKEN` e `RENDER_API_KEY`: opcionais para verificação de leitura. A suspensão de serviços não está habilitada.

Nunca use prefixos públicos como `NEXT_PUBLIC_` ou `VITE_` para segredos. Nunca cole senhas ou tokens no chat, em Issues, commits ou no frontend.

## Supabase, senha e segundo fator

1. Escolha explicitamente o projeto Supabase que atenderá o painel.
2. Execute `supabase/migrations/202612240001_apollo_admin.sql` nesse projeto. As tabelas usam RLS e não concedem acesso a `anon` nem `authenticated`; as operações passam pelo servidor com `service_role`.
3. Em **Authentication → Users**, convide/crie somente a conta definida por `APOLLO_ADMIN_EMAIL`. Use o convite e defina uma senha exclusiva de pelo menos 16 caracteres, gerada e guardada em um gerenciador de senhas. A rota de login também rejeita senhas abaixo de 12 caracteres. A senha nunca é escrita em código ou enviada ao GitHub.
4. Desative cadastro público e configure limites de autenticação e e-mail/SMTP no Supabase.
5. Para MFA, habilite TOTP no Supabase Auth, registre e verifique um autenticador na conta e só depois configure `REQUIRE_MFA=true`.
6. Adicione as variáveis server-side no projeto Vercel. Valide primeiro em Preview privado antes de disponibilizar o domínio.

A limitação persistente do painel complementa os limites nativos do Supabase Auth; mantenha os dois. Quando disponível no plano, configure regras de rate limit também no perímetro da Vercel. Nenhum sistema pode ser considerado impossível de invadir.

## Recuperação de conta fora do painel

- Guarde a senha e os códigos de recuperação do autenticador num gerenciador de senhas e mantenha uma cópia de segurança offline.
- Preserve o acesso de proprietário ao Supabase e à equipe Vercel em um segundo local seguro.
- Se perder o acesso, entre no Supabase Dashboard por uma sessão de proprietário verificada, redefina a senha ou recupere/remova o fator TOTP e registre um novo autenticador. Não existe rota pública de recuperação neste painel.
- Se `APOLLO_SESSION_KEY` for perdida, gere outra e atualize a variável Vercel; sessões existentes serão invalidadas.
- Revogue o token GitHub anterior e gere um novo com as mesmas permissões mínimas.

Não há botão de troca de senha no painel.

## Status e limites

- Ativar/ocultar no catálogo altera apenas a visibilidade administrativa salva no banco.
- `Desconhecido` significa que não houve confirmação de estado de hospedagem.
- As conexões de Vercel e Render precisam de tokens configurados no ambiente server-side. Nesta versão são verificadas em modo leitura; não pausam, retomam, publicam ou fazem rollback.
- O OpenBridge da PR #1 continua sendo uma proposta em rascunho; o painel não o apresenta como pronto.
- A renomeação move blobs rastreados e abre uma PR draft. Não reescreve imports ou referências automaticamente; revise o relatório antes do merge.
- Nenhum arquivo é excluído da branch principal, nenhum deploy ou merge é iniciado.

## Verificações

Na pasta do projeto:
```sh
npm run check
npm test
```
Os testes cobrem criptografia/tamper do cookie, atributos de segurança, validação de origem e caminhos. Testes com credenciais reais, autenticação MFA e chamadas de provedor precisam ser feitos depois da configuração no ambiente privado.
