# Apollo Ink

**Apollo Ink** é a marca do projeto. Este repositório reúne dois aplicativos móveis para monitoramento transparente de bateria e gerenciamento familiar autorizado.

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
A fundação inicial inclui os dois projetos Expo e telas iniciais. O monitoramento local no Apollo Device é um protótipo em primeiro plano. Pareamento remoto, notificações push e gerenciamento Android ainda precisam ser implementados e testados.

## Executar
Requer Node.js e npm. Na raiz:
```bash
npm install
npm run guardian
npm run device
```

## Limitações e segurança
- Android e iOS controlam a execução em segundo plano; nenhum app comum garante alertas quando o telefone está desligado.
- Notificações dependem de permissões concedidas pelo usuário.
- Bloqueio/restrição de aplicativos exige APIs e provisionamento oficial de dispositivo gerenciado, com consentimento e transparência. Não será implementado ocultamente nem com bypass de segurança.
- Chamadas de emergência e caminhos de recuperação devem permanecer disponíveis.
- Não coloque tokens, senhas ou chaves privadas no repositório.

## Licença
A licença pública ainda precisa ser adicionada com o texto integral da Apache License 2.0 antes da primeira distribuição.
