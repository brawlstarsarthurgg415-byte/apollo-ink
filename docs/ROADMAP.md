# Apollo Ink — Roadmap

## Phase 1 — Interface e base Android
- [x] Criar os projetos Expo Guardian e Device.
- [x] Criar interface familiar, com navegação por botões e linguagem simples.
- [x] Criar painel do Guardian preparado visualmente para vários aparelhos.
- [x] Criar tela de convite QR no Guardian e leitor QR no Device.
- [x] Criar campos de senha do responsável e barreira visual para configurações.
- [x] Validar exportação Expo e geração dos projetos Android no CI.
- [ ] Confirmar APKs instaláveis na execução mais recente do CI.
- [ ] Instalar e testar em aparelhos Samsung reais.

## Phase 2 — Pareamento e sincronização real
- [ ] Configurar um backend autenticado dedicado ao Apollo Ink.
- [ ] Criar convites aleatórios, de uso único, com expiração.
- [ ] Validar senha com hash seguro no backend; nunca enviar senha em texto puro no QR.
- [ ] Exigir aprovação explícita no Guardian e no Device.
- [ ] Permitir adicionar, renomear e remover vários aparelhos.
- [ ] Sincronizar bateria e estado de conexão.
- [ ] Enviar notificações push ao Guardian.

## Phase 3 — Alertas
- [ ] Configurar canais de notificação e som no Android.
- [ ] Avaliar execução em segundo plano e otimização de bateria.
- [ ] Adicionar intervalo entre alertas e aviso de carregamento.
- [ ] Documentar limitações específicas do iOS.

## Phase 4 — Gerenciamento autorizado
- [ ] Definir provisionamento Android de dispositivo gerenciado.
- [ ] Implementar inscrição visível e aprovação do proprietário.
- [ ] Avaliar restrições suportadas pelas APIs oficiais.
- [ ] Preservar chamadas de emergência e recuperação.

## Phase 5 — Publicação
- [ ] Política de privacidade e retenção de dados.
- [ ] Testes automatizados e acessibilidade.
- [ ] Builds assinadas para distribuição.
