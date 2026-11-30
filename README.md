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

## Patrocinador

O site agradece à [Peixaria Recanto do Quixito](https://www.instagram.com/peixariarecantodoquixito?hvrq=NDd4OHVodzVkczA=) pela doação dos prêmios, conforme informação fornecida para o projeto.

## Segurança

Consulte [SECURITY.md](SECURITY.md). Não publique .env, senhas, comprovantes ou arquivos da pasta data/.
