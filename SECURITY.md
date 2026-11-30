# Segurança

Não abra issues públicas com dados pessoais, comprovantes, tokens, chaves ou informações bancárias.

Para a versão real:

- variáveis secretas ficam no provedor de hospedagem, nunca no Git;
- comprovantes ficam em armazenamento privado com URLs temporárias;
- webhooks exigem validação, idempotência e reconciliação com a API do provedor;
- o painel administrativo exige autenticação e autorização no servidor;
- logs não devem conter documentos, credenciais ou conteúdo de comprovantes.

Na versão acadêmica funcional, comprovantes são gravados em `data/receipts/`, fora da pasta pública, e só podem ser abertos após login administrativo. Ao liberar uma reserva, o arquivo é removido.

O arquivo `.env` deve permanecer somente na máquina que executa o servidor. Troque a senha administrativa e o segredo de sessão antes da apresentação. O GitHub Pages contém apenas a interface estática e não recebe comprovantes.
