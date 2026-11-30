# Arquitetura proposta para produção

## Reserva concorrente

Para impedir que duas pessoas reservem o mesmo número, a versão real deve executar uma transação no servidor:

1. remover reservas expiradas;
2. tentar inserir todos os números com restrição `UNIQUE(campaign_id, number)`;
3. confirmar a transação somente se todos estiverem disponíveis;
4. devolver conflito quando qualquer número já estiver reservado ou vendido.

O navegador nunca será a fonte de verdade. Reservas expiram no servidor, com horário do servidor, após 15 minutos.

## Modelo mínimo

- `campaigns`: meta, preço, datas, modo demo/ativo e texto legal;
- `numbers`: número, estado, pedido e expiração;
- `orders`: participante, total, método, estado e identificador externo;
- `receipts`: caminho privado, tipo, tamanho e hash;
- `payment_events`: evento do provedor, idempotência, assinatura e resultado;
- `audit_log`: ação administrativa, autora e horário.

## Pix manual

O backend cria a reserva e mostra os dados de pagamento apenas depois que a venda real estiver liberada. O comprovante é enviado diretamente para um bucket privado por URL assinada, com limite de tamanho e tipos PDF/JPEG/PNG. A administradora confere o crédito no extrato e só então aprova. Comprovante isolado nunca confirma pagamento.

## Pix automático

Um adaptador de pagamentos cria uma cobrança Pix única para cada pedido. O provedor devolve QR Code e identificador. O webhook deve:

- validar assinatura e origem conforme a documentação do provedor;
- ser idempotente pelo ID do evento/pagamento;
- consultar o pagamento no provedor antes de confirmar;
- comparar valor, moeda, referência e estado aprovado;
- confirmar os números em transação única;
- registrar o evento sem guardar segredos no log.

Mercado Pago, Asaas, Efí ou a API Pix do banco podem atender ao fluxo, mas a escolha depende de cadastro, tarifas, disponibilidade para o tipo de conta e regras aplicáveis à campanha.

## Administração

Login obrigatório, autorização por papel, sessão segura, trilha de auditoria e proteção contra tentativas repetidas. Comprovantes devem ser acessíveis apenas por URL temporária e nunca por link público.
