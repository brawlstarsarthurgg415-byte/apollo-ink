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
A fundação inicial inclui os dois projetos Expo e telas iniciais. O monitoramento local no Apollo Device é um protótipo. Pareamento remoto, notificações push e gerenciamento Android ainda precisam ser implementados e testados.

## Executar
Requer Node.js e npm. Na raiz:
```bash
npm install
npm run guardian
npm run device
```

## Build de validação
O workflow de integração contínua valida a instalação e exporta os bundles Android dos dois aplicativos. Isso **não é ainda um APK instalável**. Para gerar APK/AAB de produção será necessário configurar uma conta e credenciais de build Android (por exemplo, EAS Build) e testar em aparelhos reais.

## Limitações e segurança
- Android e iOS controlam a execução em segundo plano; nenhum app comum garante alertas quando o telefone está desligado.
- Notificações dependem de permissões concedidas pelo usuário.
- Bloqueio/restrição de aplicativos exige APIs e provisionamento oficial de dispositivo gerenciado, com consentimento e transparência. Não será implementado ocultamente nem com bypass de segurança.
- Chamadas de emergência e caminhos de recuperação devem permanecer disponíveis.
- Não coloque tokens, senhas ou chaves privadas no repositório.

## Propriedade e licença
O código é publicado com **todos os direitos reservados**. A publicação pública permite visualizar o repositório, mas não concede permissão para copiar, modificar, redistribuir, sublicenciar ou usar comercialmente o código. Consulte [LICENSE](LICENSE) e [NOTICE](NOTICE).

A declaração de direitos autorais não registra automaticamente a marca “Apollo Ink”. A disponibilidade e proteção do nome comercial/marca dependem das regras e de eventual registro aplicável.
