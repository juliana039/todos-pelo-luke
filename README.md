# Todos pelo Luke

Projeto acadêmico de uma campanha solidária, com seleção de números, envio de comprovante e conferência manual em painel administrativo.

## Funcionalidades

- escolha manual ou aleatória entre 200 números;
- reserva concorrente no servidor;
- comprovante obrigatório em JPG, PNG ou PDF;
- arquivos guardados fora da pasta pública;
- aviso por e-mail para 20891691@faculdadelasalle.edu.br;
- login administrativo por senha;
- visualização privada do comprovante;
- aprovação da reserva ou liberação dos números;
- remoção do comprovante quando a reserva é liberada;
- publicação automática da parte visual no GitHub Pages.

## Executar a versão funcional

1. Instale Node.js 20 ou superior.
2. Execute npm install.
3. Copie .env.example para .env.
4. Troque ADMIN_PASSWORD e SESSION_SECRET.
5. Preencha SMTP_PASS com a credencial SMTP da conta institucional.
6. Execute npm start.
7. Abra http://localhost:4173.

O painel fica em http://localhost:4173/admin.html.

## E-mail

O projeto está preparado para Microsoft 365 em smtp.office365.com:587. A faculdade pode bloquear autenticação SMTP básica; nesse caso, é necessário solicitar liberação ou usar um provedor transacional compatível. Nenhuma senha ou credencial deve ser enviada ao GitHub.

## GitHub Pages

O endereço público funciona como apresentação visual. GitHub Pages é hospedagem estática e não executa o servidor de uploads, login ou e-mail. Para demonstrar o fluxo completo, execute o projeto localmente ou publique o servidor em uma plataforma Node com volume persistente.

## Vercel — demonstração completa

O projeto também está preparado para publicação no Vercel:

- o Express é executado como uma Vercel Function;
- `dist/` é copiado para `public/` durante o build;
- comprovantes e o estado das reservas ficam em um Vercel Blob **privado**;
- o login administrativo usa um cookie assinado;
- o e-mail é enviado pelo SMTP configurado nas variáveis protegidas do projeto.

Variáveis necessárias no Vercel: `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` e `SMTP_FROM`. `ADMIN_EMAIL` aceita um ou mais destinatários separados por vírgula. Ao conectar o Blob privado, o próprio Vercel cria `BLOB_READ_WRITE_TOKEN`. Nunca copie senhas para o repositório.

### Como explicar o fluxo para a professora

1. A pessoa escolhe um ou mais números e envia nome e comprovante; o WhatsApp é opcional.
2. O servidor verifica novamente se os números continuam disponíveis.
3. A reserva e o comprovante são gravados no armazenamento privado.
4. O servidor envia um aviso com o comprovante ao e-mail administrativo.
5. A administradora entra no painel, abre o arquivo e confere se o dinheiro realmente entrou na conta.
6. Ao aprovar, os números ficam confirmados; ao liberar, voltam a ficar disponíveis e o comprovante é removido.

O comprovante não confirma sozinho o pagamento: a aprovação depende da conferência manual do crédito recebido.

## Patrocinador

O site agradece à [Peixaria Recanto do Quixito](https://www.instagram.com/peixariarecantodoquixito?hvrq=NDd4OHVodzVkczA=) pela doação dos prêmios, conforme informação fornecida para o projeto.

## Segurança

Consulte [SECURITY.md](SECURITY.md). Não publique .env, senhas, comprovantes ou arquivos da pasta data/.
