# Setup da base funcional

## O que já existe

Next.js App Router, TypeScript, tela de entrada em português, login Google direto (OpenID Connect com PKCE), callback e logout, validação de proprietário no servidor, cookies HttpOnly/SameSite e POSTs com verificação de origem. Sem autenticação configurada, o desenvolvimento no loopback pode exibir somente a prévia privada local se `.private/source-preview.json` existir; fora desse caso o acesso fica fechado.

Parser XLSX, serviço de publicação transacional, endpoint POST protegido e consulta do ranking estão implementados. O botão só é habilitado com OAuth, banco de leitura/escrita e Drive configurados. As migrações 0001 e 0002 foram aplicadas no projeto Supabase configurado, e login, Drive e primeira publicação foram exercitados localmente. Backup/restauração isolada conferiu; validação com outra conta ainda pende. Não há provisionamento automático.

## Executar localmente

1. Usar Node.js 24.15.0 (`.nvmrc`) e executar `npm ci` no mesmo ambiente que será usado para iniciar a aplicação. No PowerShell, usar `npm.cmd ci`; no WSL, `npm ci`.
2. Copiar `.env.example` para `.env.local`, se for configurar serviços. Não preencher segredos em arquivos versionáveis ou na conversa. A URL administrativa do banco fica em `.env.migration.local`, separada da aplicação.
3. No PowerShell, executar `npm.cmd run dev`; no WSL, `npm run dev`. Abrir http://localhost:3000, igual ao `APP_ORIGIN`. A política padrão do PowerShell pode bloquear `npm.ps1` quando se digita `npm`; no Prompt de Comando, `npm run dev` funciona normalmente.

Neste computador, o checkout de trabalho fica no filesystem Linux do WSL, em `~/projects/oraculo-musical`. Não execute a aplicação a partir do checkout em `/mnt/c`: binários nativos do `node_modules` dependem do sistema operacional. Abra o projeto pelo VS Code com `code .` executado dentro da pasta WSL ou navegue pelo caminho `\\wsl.localhost\Ubuntu\home\mauricio\projects\oraculo-musical`.

Para usar o checkout existente em outro WSL, instale Git for Windows e configure o Git Linux para reutilizar o Git Credential Manager do Windows: `git config --global credential.helper "/mnt/c/Program\ Files/Git/mingw64/bin/git-credential-manager.exe"`. Depois, faça `git push` no terminal WSL e conclua a autenticação do GitHub no navegador, se solicitado. Isso mantém o token no Windows Credential Manager, sem gravá-lo no repositório.

Não compartilhe `node_modules` entre Windows e WSL: dependências nativas como Lightning CSS são específicas do sistema operacional. Se alternar o ambiente neste checkout, execute `npm ci` nele antes de iniciar a aplicação.

Sem credenciais a aplicação inicia e mostra somente a preparação de acesso. Nenhuma chave de serviço é necessária para build. `APP_ORIGIN` deve ser a origem exata usada no navegador; em produção usar HTTPS. Não usar Host/Forwarded recebidos para decidir a origem confiável.

## Configuração: login Google

O login é feito diretamente com o Google (OpenID Connect com PKCE), sem Supabase Auth. Não enviar segredos na conversa. Nenhum serviço é configurado automaticamente. A troca a partir do Supabase está em [migracao-railway.md](migracao-railway.md).

1. No Google Cloud/Google Auth Platform, configurar nome do aplicativo, e-mail de suporte e Audience. Em modo Testing, incluir somente o seu e-mail como test user. Escopo necessário: apenas `openid`. Não adicionar Drive ao login.
2. Criar um cliente OAuth do tipo Web application. Redirect URI: `APP_ORIGIN` + `/auth/callback`, exatamente. Local: `http://localhost:3000/auth/callback`; hospedado: a URL HTTPS equivalente, sem curingas.
3. Em `.env.local`, preencher `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` e `AUTH_SESSION_SECRET` (`openssl rand -base64 48`; no mínimo 32 caracteres). Usar um segredo diferente em cada ambiente.
4. `OWNER_USER_ID` é o UUID interno do dono, gravado como ator em sincronizações, congelamentos e capas. Quem veio do Supabase mantém o UUID que já usava. Em instalação nova, gerar um com `node -e "console.log(crypto.randomUUID())"`.
5. Com o servidor parado, executar `npm run auth:owner-sub`, entrar com a conta do dono e copiar `OWNER_GOOGLE_SUB` para `.env.local`. A autorização usa esse identificador estável, não o e-mail.
6. Reiniciar `npm run dev`, entrar com Google, conferir que a sua conta entra e sair.

Páginas e endpoints validam a sessão no servidor de forma independente: cookie assinado (HMAC-SHA256), HttpOnly, SameSite=Lax, `__Host-` em HTTPS, 14 dias, com `sub` igual a `OWNER_GOOGLE_SUB`. Outra conta não recebe sessão. Trocar `AUTH_SESSION_SECRET` ou `OWNER_GOOGLE_SUB` encerra todas as sessões. Não há cadastro: só o `sub` configurado entra. A verificação em duas etapas da conta Google pode continuar ativa.

## Banco e migrações

Os passos abaixo citam o painel do Supabase, usado até a migração. No Railway, seguir [migracao-railway.md](migracao-railway.md), que usa os mesmos scripts.

1. Abrir Connect no painel. Para migração, usar conexão direta ou Session pooler caso a rede local não suporte IPv6; não usar Transaction pooler para o runner, que mantém lock de sessão.
2. Criar `.env.migration.local` apenas no ambiente local de manutenção, com uma linha `DATABASE_MIGRATION_URL=<URI_ADMINISTRATIVA>`. Substituir a senha e codificar caracteres especiais na URI. Não colocar essa variável em `.env.local`: o Next carrega esse arquivo no servidor web. Manter verificação TLS; nunca usar `rejectUnauthorized=false`. Se necessário, configurar o certificado CA conforme as instruções de conexão do painel.
3. Em banco novo e dedicado ao projeto, executar `npm run db:migrate`. Em banco com dados, fazer backup/restauração de ensaio antes. Executar novamente deve indicar “Já aplicada”, sem recriar tabelas.
4. No SQL Editor administrativo, criar dois usuários LOGIN com senhas distintas e apenas os grupos já criados pela migração. Exemplo abaixo contém placeholders; substituir em ambiente privado, nunca salvar senhas no Git:

   ```sql
   create role oraculo_web login inherit password '<SENHA_FORTE_LEITURA>';
   create role oraculo_importer login inherit password '<SENHA_FORTE_SYNC>';
   grant oraculo_reader to oraculo_web;
   grant oraculo_sync to oraculo_importer;
   grant connect on database postgres to oraculo_web, oraculo_importer;
   ```

5. Preparar DATABASE_READ_URL com oraculo_web e DATABASE_SYNC_URL com oraculo_importer. No pooler compartilhado, preservar host/porta do painel e usar o usuário customizado com sufixo do projeto conforme configuração do pooler. Não copiar a credencial postgres para essas variáveis. As consultas usam a primeira URL; a sincronização e a migração de publicação usam a segunda. Mantenha a credencial administrativa fora do runtime.
6. Não expor o schema `oraculo` na Data API nem conceder privilégios a anon/authenticated. Essas tabelas são acessadas apenas pelo backend com roles SQL próprias. Não ativar a Data API para contornar erro de permissão SQL.
7. Conferir no banco: role de leitura consegue SELECT, mas UPDATE/DELETE de originais são negados; role de sincronização também não altera originais. A migração deve continuar sendo operada somente por administrador.
8. Guardar a URL administrativa apenas no ambiente de manutenção. Preparar o backup criptografado e ensaiar a restauração conforme [backup.md](backup.md). O destino inicial é local e privado; ainda será necessária uma cópia fora deste computador. Não criar bucket, assinatura paga ou cobrança automática para concluir este setup.

Referência: [conexões PostgreSQL no Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres). Login Google, senha de banco e credencial Drive são três configurações independentes.

`DATABASE_MIGRATION_URL` é credencial administrativa, usada somente pelo comando de manutenção que lê `.env.migration.local`. Configurar TLS verificado para banco remoto. Executar `npm run db:migrate`: runner usa lock, transação por arquivo e checksum para impedir edição de migração já aplicada. Reiniciar o servidor web após retirar uma credencial administrativa antiga de `.env.local`.

A migração cria esquema privado `oraculo`, fora do esquema público; não adicioná-lo aos schemas expostos na Data API. Cria papéis de grupo `oraculo_reader` e `oraculo_sync` sem login. O administrador deve criar identidades LOGIN com senhas aleatórias fora do Git, conceder a cada uma apenas seu grupo correspondente e configurar as URLs distintas. Não usar superusuário, proprietário das tabelas ou service_role no runtime. A credencial administrativa não deve estar na hospedagem web.

O leitor recebe SELECT. O sincronizador recebe INSERT limitado e UPDATE apenas do estado de execuções, publicação, lease e estado derivado; não pode alterar/excluir originais, versões ou identidades. Cadastro da pasta fonte é manutenção administrativa, nunca enviado pelo navegador. Não há credenciais LOGIN criadas automaticamente.

Depois de aplicar as migrações, cadastre a pasta autorizada como administrador do banco, substituindo o ID pelo valor privado do Drive:

```sql
INSERT INTO oraculo.sources(season, folder_id) VALUES (2026, '<ID_DA_PASTA_PRIVADA>');
```

Não coloque o ID real no Git nem o envie na conversa. A aplicação só sincroniza a temporada e a pasta configuradas no servidor, e exige que esse cadastro coincida.

Antes de qualquer migração de produção, fazer backup e restauração isolada conforme [arquitetura](architecture.md). O runner não cria backup e esta etapa não realizou um ensaio de restauração hospedada.

## Verificações

| Comando | Cobertura |
| --- | --- |
| `npm run lint` | ESLint/Next/TypeScript |
| `npm run typecheck` | Tipos sem emitir código |
| `npm test` | Autorização do dono e validação de origem |
| `npm run test:integration` | Migração, SELECT permitido, escrita negada, originais protegidas, limites e soma |
| `npm run test:e2e` | HTTP real contra Next local sem segredos: redirecionamento, no-store, preparação, origem e métodos |
| `npm run build` | Build de produção sem credenciais |

Sem `DATABASE_TEST_URL`, testes de banco usam PGlite (PostgreSQL WASM) em memória. Com essa variável, usam PostgreSQL dedicado; o banco deve ser descartável e não conter esquema/papéis do projeto. Os testes executam em transação e fazem rollback. Nunca fornecer URL de produção. A CI configura PostgreSQL 17 com credenciais explicitamente fictícias e sem acesso ao Drive.

E2E atual faz build e inicia o servidor de produção isolado na porta 3100; usa cliente HTTP do Playwright, não automação visual. Isso verifica os cabeçalhos efetivos de produção, que diferem dos cabeçalhos do servidor de desenvolvimento do Next. Sem credenciais não comprova login real. CI foi criada no repositório; só será executada remotamente após envio ao GitHub.

## Próximo passo

O usuário dispensou por ora os ensaios com segunda conta e pasta privada de teste; não registrar esses cenários como validados. A sincronização com serviços reais publicou a fonte pessoal e confirmou idempotência, e a restauração isolada conferiu. A interface pode mostrar campos competitivos transcritos da planilha, mas resultados oficiais dependem das decisões em [decisions.md](decisions.md). Se uma credencial administrativa for retirada de `.env.local`, reiniciar o servidor web para que deixe o processo.


## Ativação das capas

Aplicar a migração `0006_album_artwork.sql` pelo procedimento administrativo acima, com backup verificado, antes de ativar a busca em produção. O aplicativo continua consultável antes dessa migração, com os discos de fallback e busca de capas desabilitada. Nenhuma API key é necessária. Após disponibilizar o código e aplicar a migração, abrir Sincronização e usar Buscar capas para o catálogo já importado. Requisitos de rede, comportamento e validação real pendente estão em [artwork.md](artwork.md).

## Ativação dos desempates manuais

Aplicar `0008_top50_manual_decisions.sql` pelo fluxo administrativo, publicar o código e sincronizar o XLSX com a aba `Desempates Top 50`. O parser `2026.4` aceita a aba opcional; uma versão já publicada pode ser reprocessada sem alterar seu conteúdo. Sem a migração, o catálogo continua disponível e a central informa que decisões não podem ser lidas. Sem a tabela na planilha, nenhum texto histórico é convertido em decisão. Conferir o contrato e os casos de revisão em [top50-manual-decisions.md](top50-manual-decisions.md).

## Temporadas e regras

A configuração por ano, os adaptadores de campeonato, as rotas com `temporada`, a migração aditiva e o procedimento de ativação de 2027 estão em [temporadas.md](temporadas.md). A página privada de regras independe de uma fonte importada.
