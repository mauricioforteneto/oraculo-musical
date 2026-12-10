# Migração do Supabase para o Railway

Roteiro para levar o banco PostgreSQL e o login Google do Supabase para o Railway. O código está pronto e testado. **Nenhuma conta foi alterada** (Supabase, Railway, Google Cloud) e nada foi implantado.

Cada fase marcada com **⏸ Aprovação** altera uma conta externa ou a produção. Ela só começa depois do seu sim explícito para aquela fase. Um sim vale só para a fase em que foi dado. As demais fases rodam apenas na sua máquina.

## O que muda

| Item | Antes | Depois |
| --- | --- | --- |
| Login | Supabase Auth (Google via Supabase) | Google OpenID Connect direto no app: PKCE S256, `state`, `nonce` e escopo `openid` |
| Sessão | Cookies do Supabase, renovados no proxy | Cookie `__Host-oraculo-session` assinado (HMAC-SHA256), HttpOnly, SameSite=Lax, 14 dias, sem armazenamento no servidor |
| Quem entra | UUID do Supabase igual a `OWNER_USER_ID` | `sub` da conta Google igual a `OWNER_GOOGLE_SUB` |
| Ator gravado no banco | `OWNER_USER_ID` | **O mesmo** `OWNER_USER_ID`. `requested_by`, `frozen_by` e `selected_by` continuam com o mesmo UUID |
| Banco | Supabase Postgres | Railway Postgres, com as mesmas migrações, papéis e permissões |
| Drive | Conta de serviço | Sem mudança |

O que **não** muda: regras de negócio, rotas, papéis SQL (`oraculo_reader`, `oraculo_sync`), a separação da credencial administrativa e a integração com o Drive.

Para encerrar todas as sessões, troque `AUTH_SESSION_SECRET` ou `OWNER_GOOGLE_SUB`. Os dois valores são lidos a cada requisição.

## Ferramentas novas

| Comando | Faz | Altera algo? |
| --- | --- | --- |
| `npm run auth:owner-sub` | Login Google local que imprime o `sub` da conta, somente no terminal | Não |
| `npm run db:migrate` | Já existia. Aplica `db/migrations` | Sim, no banco de `DATABASE_MIGRATION_URL` |
| `npm run db:backup` | Já existia. Gera o dump criptografado com GPG | Não (só lê) |
| `npm run db:restore` | Carrega os dados de um `.dump.gpg` em um destino **recém-migrado e vazio**, numa única transação | Sim, no destino. Recusa destino com dados |
| `npm run db:compare` | Compara origem e destino: tabelas, colunas, restrições, índices, papéis, permissões e, por tabela, contagem e hash do conteúdo | Não (transação só leitura) |

Todos exigem TLS `verify-full` com a CA do servidor e não imprimem URLs, senhas nem linhas de dados. As variáveis ficam em `.env.migration.local`, que é ignorado pelo Git:

```bash
# Origem (Supabase) — somente leitura no compare
DATABASE_SOURCE_URL=postgresql://postgres.<ref>:<SENHA>@<host-do-session-pooler>:5432/postgres
SOURCE_CA_CERT=.private/supabase-ca.crt
# Destino (Railway, URL pública do TCP proxy)
DATABASE_TARGET_URL=postgresql://postgres:<SENHA>@<host-do-proxy>:<porta>/railway
TARGET_CA_CERT=.private/railway-ca.crt
```

### Ensaio feito em 10/12/2026 (dados sintéticos)

O roteiro abaixo foi executado de ponta a ponta com dois PostgreSQL 16 locais, cada um com TLS e CA própria. Nenhum dado pessoal foi usado.

1. `db:migrate` nos dois bancos, com `?sslmode=verify-full&sslrootcert=…` na URL: 0001 a 0009 aplicadas.
2. `db:compare` antes da cópia: estrutura e permissões iguais, dados diferentes. Saída 1, como esperado.
3. `db:backup` na origem, gerando o `.dump.gpg`.
4. `db:restore` sem confirmação: recusado. Com backup truncado: nada confirmado, linhas-semente intactas. Real: concluído.
5. `db:compare` depois: as 24 tabelas, as 9 migrações, os 2 papéis e as 100 permissões iguais, com "Origem e destino são equivalentes".
6. `db:restore` repetido: recusado ("O destino já tem dados").
7. App de produção (`next start`) apontado para o destino com os papéis `oraculo_web`/`oraculo_importer`:
   - Sessão do dono: páginas com 200.
   - Sem cookie, outra conta ou cookie adulterado: redirecionamento para o login.
   - Logout: apaga o cookie.
   - `DATABASE_CA_CERT` com a CA certa conecta; com outra CA é recusado.

O ensaio **não** cobriu: o login real no Google (exige o seu cliente OAuth), um servidor do Railway, PostgreSQL 17/18 nem o volume real dos seus dados.

---

## Fase 0 — Revisão do código (local)

1. Revisar e mesclar o branch com o novo login e os scripts. Sem deploy.
2. Rodar `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:integration` e `npm run test:e2e`.

## Fase 1 — ⏸ Aprovação: Google Cloud (cliente OAuth)

Hoje o cliente OAuth tem como redirect o callback do Supabase (`https://<ref>.supabase.co/auth/v1/callback`). **Não remova esse redirect agora**: ele mantém o login atual funcionando até a troca.

1. Em Google Auth Platform → Clients, abrir o cliente Web existente (ou criar um novo do tipo *Web application*).
2. Em *Authorized redirect URIs*, **adicionar**:
   - `http://localhost:3000/auth/callback` (teste local)
   - `https://<domínio-do-app-no-railway>/auth/callback`. Adicionar depois da Fase 6, quando o domínio existir.
3. Client secret: o Google normalmente não exibe de novo o segredo de um cliente antigo. Se você não tiver o valor, use *Add secret* para criar um segundo segredo. O antigo continua valendo para o Supabase até a desativação.
4. Data Access / escopos: basta `openid`. O app não pede e-mail, perfil nem Drive.
5. Se o app estiver em modo *Testing*, manter a sua conta como test user.

## Fase 2 — Login novo, local, ainda com o banco do Supabase

Nenhuma conta muda nesta fase. Em `.env.local`:

```bash
GOOGLE_OAUTH_CLIENT_ID=<client id>
GOOGLE_OAUTH_CLIENT_SECRET=<client secret>
AUTH_SESSION_SECRET=<saída de: openssl rand -base64 48>
OWNER_USER_ID=<o mesmo UUID de hoje — não trocar>
OWNER_GOOGLE_SUB=<passo 2>
```

1. Remover `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` do `.env.local`, porque o código não os usa mais. Manter `DATABASE_READ_URL` e `DATABASE_SYNC_URL` do Supabase por enquanto.
2. Com o `npm run dev` parado, rodar `npm run auth:owner-sub`, abrir o link e entrar com a sua conta. Copiar a linha `OWNER_GOOGLE_SUB=…`. O `sub` é o identificador estável da conta e não muda se o e-mail mudar.
3. Rodar `npm run dev`, entrar com Google e conferir Início, Álbuns, Top 50 e Sincronização. Depois sair.
4. Opcional: tentar outra conta Google, que deve voltar com "Esta conta não tem acesso".

## Fase 3 — ⏸ Aprovação: criar o projeto e o Postgres no Railway

> Custo: o Railway cobra por uso. O README deste projeto registra "não habilitar cobranças ou planos pagos". Confira o plano antes de criar. Esta decisão é sua.

1. Antes, ver a versão da origem. No SQL Editor do Supabase: `show server_version;`. No Railway, escolher a **mesma major ou uma mais nova**. O `pg_dump`/`pg_restore` local precisa ser ≥ a maior das duas.
2. Criar o projeto e o serviço PostgreSQL. Anotar o host/porta do **TCP proxy público** e a senha do `postgres`. Não copiar esses valores para o Git nem para a conversa.
3. Obter a CA do servidor para `verify-full`. O README do template ([railwayapp-templates/postgres-ssl](https://github.com/railwayapp-templates/postgres-ssl)) informa duas coisas:
   - A imagem gera uma CA própria em `/var/lib/postgresql/data/certs/root.crt`.
   - O certificado inclui o domínio do TCP proxy e o domínio privado.

   A documentação do próprio Railway não pôde ser lida neste ambiente. Confira no painel. Um caminho:

   ```bash
   # primeira e única conexão sem verificar o certificado (cifrada, mas sujeita a interceptação)
   psql "postgresql://postgres@<host-do-proxy>:<porta>/railway?sslmode=require" \
     -Atc "select pg_read_file('/var/lib/postgresql/data/certs/root.crt')" > .private/railway-ca.crt
   chmod 600 .private/railway-ca.crt
   ```

   Se o painel do Railway oferecer um shell no serviço, compare a impressão digital: `openssl x509 -noout -fingerprint -sha256 -in root.crt` nos dois lados. A partir daqui, usar só `verify-full`:

   ```bash
   psql "postgresql://postgres@<host-do-proxy>:<porta>/railway?sslmode=verify-full&sslrootcert=.private/railway-ca.crt" -c "select version();"
   ```

## Fase 4 — ⏸ Aprovação: estrutura no Railway

Altera o banco novo, que ainda está vazio. Não toca no Supabase.

1. Em `.env.migration.local`, definir temporariamente:
   ```
   DATABASE_MIGRATION_URL=postgresql://postgres:<SENHA>@<host-do-proxy>:<porta>/railway?sslmode=verify-full&sslrootcert=.private/railway-ca.crt
   ```
2. Rodar `npm run db:migrate`. O resultado esperado é "Aplicada" de 0001 a 0009. Rodar de novo deve mostrar "Já aplicada".
3. Criar os logins do runtime (senhas novas e aleatórias, fora do Git):
   ```sql
   create role oraculo_web login inherit password '<SENHA_FORTE_LEITURA>';
   create role oraculo_importer login inherit password '<SENHA_FORTE_SYNC>';
   grant oraculo_reader to oraculo_web;
   grant oraculo_sync to oraculo_importer;
   grant connect on database railway to oraculo_web, oraculo_importer;
   ```

## Fase 5 — ⏸ Aprovação: cópia dos dados

Só lê o Supabase e escreve no Railway. A partir do backup, **não sincronize nem congele nada** no app antigo, senão a cópia fica desatualizada.

1. Backup da origem, com `DATABASE_MIGRATION_URL` apontando de volta para o Supabase e `BACKUP_CA_CERT=.private/supabase-ca.crt`: rodar `npm run db:backup`. Guarde o arquivo: ele é também o ponto de retorno.
2. Restaurar no destino:
   ```bash
   RESTORE_BACKUP_FILE=.private/backups/<arquivo>.dump.gpg \
   RESTORE_TARGET_CONFIRM=<host-do-proxy, exatamente como em DATABASE_TARGET_URL> \
   npm run db:restore
   ```
   O script confere se o destino tem exatamente as migrações do repositório e só linhas-semente. Os dados são reordenados pelas chaves estrangeiras, que continuam verificadas, e entram numa transação. Em qualquer falha, nada é confirmado.
3. Rodar `npm run db:compare`. **Só seguir se terminar com "Origem e destino são equivalentes."** Diferenças em `permissões dos papéis do app` indicam um grant manual feito só no Supabase. Revise antes de seguir.

## Fase 6 — ⏸ Aprovação: deploy do app no Railway

1. Criar um serviço a partir do repositório GitHub, no branch principal. O Node 24 vem de `engines`/`.nvmrc`. Build: `npm run build`. Start: `npm run start` (`next start` usa a variável `PORT`).
2. Gerar o domínio público e voltar à Fase 1, passo 2, para cadastrar `https://<domínio>/auth/callback`. Esse passo também pede aprovação.
3. Variáveis do serviço (todas secretas, nenhuma `NEXT_PUBLIC_`):

   | Variável | Valor |
   | --- | --- |
   | `APP_ORIGIN` | `https://<domínio>`, exato |
   | `APP_TIMEZONE` | `America/Sao_Paulo` |
   | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Fase 1 |
   | `AUTH_SESSION_SECRET` | **novo** valor, diferente do local |
   | `OWNER_GOOGLE_SUB`, `OWNER_USER_ID` | Fase 2 |
   | `DATABASE_READ_URL` | `postgresql://oraculo_web:<senha>@<domínio-privado>:5432/railway`, **sem** `sslmode` |
   | `DATABASE_SYNC_URL` | `postgresql://oraculo_importer:<senha>@<domínio-privado>:5432/railway`, **sem** `sslmode` |
   | `DATABASE_CA_CERT` | Conteúdo de `.private/railway-ca.crt`. Com ele o app verifica certificado e host (`verify-full`) |
   | `GOOGLE_DRIVE_FOLDER_ID` ou `SEASON_SOURCES_JSON`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `SOURCE_SEASON` | Os mesmos de hoje |

   Use o domínio privado do serviço Postgres (variável `RAILWAY_PRIVATE_DOMAIN`). O certificado da imagem inclui esse nome. **Não** coloque `DATABASE_MIGRATION_URL` nem a senha do `postgres` no serviço web.
4. Fazer o deploy.

## Fase 7 — Verificação depois da troca

1. Abrir `https://<domínio>`, entrar com Google, conferir Início, Álbuns, Top 50, Playoffs, Estatísticas e Histórico. Os dados devem ser os mesmos do app antigo.
2. Rodar `npm run db:compare` de novo **antes** de sincronizar, para confirmar que nada mudou desde a cópia.
3. Fazer uma sincronização (o botão Sincronizar). Conferir em `/sincronizacao`.
4. Sair e conferir que `/` volta para o login.

## Retorno (se algo der errado antes da Fase 8)

O Supabase não foi alterado. Para voltar, use o app local na versão anterior ao novo login (`git checkout` do commit anterior), com as variáveis do Supabase. Atenção: sincronizações feitas no Railway depois da troca não existem no Supabase.

## Fase 8 — ⏸ Aprovação: desativar o Supabase (depois de alguns dias de uso estável)

1. Fazer um backup final do Supabase (`npm run db:backup`) e guardá-lo fora deste computador.
2. No Google, remover o redirect do Supabase e o client secret antigo, se você criou um novo.
3. Pausar ou excluir o projeto Supabase.
4. Daqui em diante, o backup usa o Railway: `DATABASE_MIGRATION_URL` com a URL pública do Railway e `BACKUP_CA_CERT=.private/railway-ca.crt`. Veja [backup.md](backup.md).

O README da imagem também descreve backups opcionais (pgBackRest para armazenamento S3-compatível). Eles exigem um bucket e podem gerar custo, por isso ficam fora deste roteiro.
