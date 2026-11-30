# Todos pelo Luke

Demonstração visual e funcional de uma campanha solidária para custear a cirurgia do Luke.

> **Sem cobrança real.** A campanha está bloqueada em modo demonstração até validação jurídica, regulamento e contratação de um provedor Pix.

## O que já funciona

- seleção manual e aleatória entre 200 números;
- estados disponível, selecionado, reservado e confirmado;
- reserva por 15 minutos e sincronização entre abas do mesmo navegador;
- fluxo demonstrativo de Pix manual com comprovante e Pix automático;
- painel administrativo para aprovar ou recusar reservas simuladas;
- layout responsivo e identidade em verde, rosa e creme;
- nenhum dado pessoal, chave Pix ou segredo no código.

Abra `dist/index.html` ou sirva a pasta `dist/` com um servidor estático. O painel está em `dist/admin.html`.

## Limites da demonstração

Os dados ficam apenas no `localStorage` do navegador. A concorrência real entre pessoas, o armazenamento privado de comprovantes e o webhook Pix exigem backend e banco transacional. A proposta para produção está em [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

## Ativação real

Não habilite pagamento antes de concluir os itens de [docs/LANCAMENTO-SEGURO.md](docs/LANCAMENTO-SEGURO.md). O parecer jurídico é indispensável: rifas particulares pagas por pessoa física não são autorizadas como promoção comercial, e operações filantrópicas dependem de entidade elegível e autorização prévia.

## Privacidade e segurança

Consulte [SECURITY.md](SECURITY.md). Nunca publique `.env`, credenciais, chaves Pix, documentos, telefones ou comprovantes no repositório.
