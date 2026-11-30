# Segurança

Não abra issues públicas com dados pessoais, comprovantes, tokens, chaves ou informações bancárias.

Para a versão real:

- variáveis secretas ficam no provedor de hospedagem, nunca no Git;
- comprovantes ficam em armazenamento privado com URLs temporárias;
- webhooks exigem validação, idempotência e reconciliação com a API do provedor;
- o painel administrativo exige autenticação e autorização no servidor;
- logs não devem conter documentos, credenciais ou conteúdo de comprovantes.

Esta demonstração usa somente dados locais do navegador e pode ser reiniciada pelo painel.
