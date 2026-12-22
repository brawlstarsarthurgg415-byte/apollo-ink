# Apollo Ink

**Apollo Ink** é o nome de uma empresa fictícia criada como conceito de projeto. No momento, ela não está formalizada nem registrada como empresa ou pessoa jurídica. O nome identifica a marca conceitual deste projeto e não afirma que exista uma empresa legalmente constituída.

Este repositório contém dois aplicativos móveis para monitoramento transparente de bateria e gerenciamento familiar autorizado.

## Aplicativos
- **Apollo Guardian** — painel do responsável: dispositivos pareados, nível de bateria, limites de alerta e controles autorizados.
- **Apollo Device** — aplicativo no aparelho acompanhado: leitura da bateria e lembretes locais de carga.

## Estrutura
```
apps/
  guardian/   # painel do responsável (Expo / React Native)
  device/     # aplicativo do dispositivo (Expo / React Native)
docs/         # arquitetura e roteiro técnico
```

## Estado atual
Os dois projetos Expo têm telas iniciais. O Apollo Device contém leitura local de bateria e lembrete local de bateria baixa. O Guardian ainda é um painel demonstrativo. Pareamento remoto, sincronização, notificações push e gerenciamento Android autorizado ainda precisam ser implementados e testados.

## Executar
Requer Node.js e npm. Na raiz:
```bash
npm install
npm run guardian
npm run device
```

## Compilação Android
O GitHub Actions compila **APKs de depuração instaláveis** para Apollo Guardian e Apollo Device. Abra a aba Actions do repositório, entre na execução mais recente concluída com sucesso e baixe os artefatos `apollo-guardian-debug-apk` e `apollo-device-debug-apk`. Cada artefato é um ZIP que contém o APK correspondente.

Esses são APKs de depuração para testes, não versões de lançamento assinadas para distribuição pública. Antes de publicar, ainda serão necessários assinatura de release, política de privacidade, testes em aparelhos reais e revisão de segurança.

## Limitações e segurança
- Android e iOS controlam a execução em segundo plano; nenhum app comum garante alertas quando o telefone está desligado.
- Notificações dependem de permissões concedidas pelo usuário.
- Bloqueio/restrição de aplicativos exige APIs e provisionamento oficial de dispositivo gerenciado, com consentimento e transparência. Não será implementado ocultamente nem com bypass de segurança.
- Chamadas de emergência e caminhos de recuperação devem permanecer disponíveis.
- Não coloque tokens, senhas ou chaves privadas no repositório.

## Propriedade e licença
O código é publicado com **todos os direitos reservados**. A publicação pública permite visualizar o repositório, mas não concede permissão para copiar, modificar, redistribuir, sublicenciar ou usar comercialmente o código. Consulte [LICENSE](LICENSE) e [NOTICE](NOTICE).

A declaração de direitos autorais não registra automaticamente a marca “Apollo Ink”. A disponibilidade e proteção do nome comercial/marca dependem das regras e de eventual registro aplicável.
