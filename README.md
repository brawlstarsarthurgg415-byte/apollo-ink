# Apollo Ink

**Apollo Ink** é o nome de uma empresa fictícia criada como conceito de projeto. No momento, ela não está formalizada nem registrada como empresa ou pessoa jurídica.

O projeto contém dois aplicativos Android para acompanhamento transparente da bateria de aparelhos da família.

## Aplicativos

- **Apollo Guardian** — aplicativo do responsável, com painel para vários aparelhos, criação de convite por QR Code e definição de senha de responsável.
- **Apollo Device** — aplicativo do aparelho acompanhado, com leitura da bateria, lembrete local, leitor de QR Code e solicitação da senha do responsável.

## Experiência atual

As telas foram redesenhadas para uso familiar, com linguagem simples, botões diretos e sem exigir terminal ou conhecimento técnico. O fluxo visual previsto é:

1. No Guardian, o responsável adiciona um aparelho, dá um nome e cria uma senha de seis números.
2. O Guardian apresenta um QR Code de convite.
3. No Device, a pessoa lê o QR Code e informa a senha do responsável.
4. O responsável poderá acompanhar vários aparelhos no painel.

**Importante:** a interface de convite e leitura está implementada, mas o pareamento remoto ainda não está concluído. O QR atual é apenas uma demonstração local; não cria uma associação real, não valida a senha no servidor e não sincroniza aparelhos. Não trate o estado visual como prova de conexão. É necessário configurar e proteger um backend antes de usar essa função com aparelhos reais.

## Recursos já presentes

- Leitura local do nível e estado de bateria no Apollo Device.
- Lembrete local de bateria baixa, sujeito às permissões do Android.
- Painel visual do Guardian preparado para vários aparelhos.
- Fluxo visual de criação e leitura de convite QR.
- Solicitação visual da senha do responsável para entrar nas configurações do Device.

A validação da senha e o desbloqueio remoto ainda dependem do backend autenticado. Não armazene senhas em texto puro nem coloque segredos de servidor no aplicativo.

## Estrutura

```
apps/
  guardian/   # painel do responsável (Expo / React Native)
  device/     # aplicativo do aparelho acompanhado
docs/         # arquitetura e roteiro técnico
projects/
  ssh-openbridge/ # relay autenticado e agente de túnel SSH para Termux
```

## Projeto adicional em desenvolvimento

- **SSH OpenBridge** — projeto separado em `projects/ssh-openbridge`, com relay WebSocket autenticado, agente para Termux, cliente CLI e painel web. Consulte o README do projeto para configuração e limitações do MVP.

## Executar

Requer Node.js e npm. Na raiz:

```bash
npm install
npm run guardian
npm run device
```

## Compilação Android

O GitHub Actions compila APKs de depuração para Guardian e Device. Abra a aba Actions do repositório, selecione uma execução concluída com sucesso e baixe os artefatos `apollo-guardian-debug-apk` e `apollo-device-debug-apk`. Cada artefato ZIP contém o APK correspondente.

Esses APKs são para testes, não versões assinadas para distribuição pública. Antes de publicar, serão necessários assinatura de release, política de privacidade, testes em aparelhos reais e revisão de segurança.

## Privacidade e segurança

- O acompanhamento deve ser visível e autorizado nos aparelhos envolvidos.
- O backend deverá usar convites aleatórios de uso único, expiração, aprovação explícita e armazenamento seguro de credenciais.
- Não coloque tokens, senhas ou chaves privadas no repositório.
- Android e iOS controlam a execução em segundo plano; nenhum app comum garante alertas quando o telefone está desligado.
- Notificações dependem de permissões concedidas pelo usuário.
- Restrições de aparelho exigem APIs oficiais e provisionamento autorizado; não serão implementadas de forma oculta.
- Chamadas de emergência e caminhos de recuperação devem permanecer disponíveis.

## Propriedade e licença

O código é publicado com **todos os direitos reservados**. A publicação pública permite visualizar o repositório, mas não concede permissão para copiar, modificar, redistribuir, sublicenciar ou usar comercialmente o código. Consulte [LICENSE](LICENSE) e [NOTICE](NOTICE).

A declaração de direitos autorais não registra automaticamente a marca “Apollo Ink”. A disponibilidade e proteção do nome comercial/marca dependem das regras e de eventual registro aplicável.
