# Migração do Supabase para o Railway

> **Suspensa em 15/12/2026.** O app voltou ao login e ao banco do Supabase (código anterior ao PR #5). A cópia do banco nunca rodou e o Postgres do Railway ficou como estava. O workflow e os scripts continuam no repositório e só rodam à mão. Antes de retomar, o login Google direto precisaria ser reaplicado.

Roteiro para levar o banco PostgreSQL e o login Google do Supabase para o Railway. O código está pronto e testado. **Nenhuma conta foi alterada** (Supabase, Railway, Google Cloud) e nada foi implantado.

Cada fase marcada com **⏸ Aprovação** altera uma conta externa ou a produção. Ela só começa depois do seu sim explícito para aquela fase. Um sim vale só para a fase em que foi dado.

Nada roda no seu computador: os valores vêm do painel do Supabase, e a cópia do banco é feita pelo workflow manual **Migração para o Railway** no GitHub Actions.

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

## Ferramentas

O workflow `.github/workflows/migracao-railway.yml` só roda quando é disparado à mão, na `main`, e no ambiente `migracao-railway` do GitHub. Cada execução faz uma etapa, chamando `scripts/migracao-railway.sh`:

| Etapa | Faz | Altera algo? |
| --- | --- | --- |
| `ca-railway` | Lê a CA própria do Postgres do Railway. Confere que ela assina o certificado do servidor e cobre o host. Imprime o PEM e a impressão digital | Não |
| `verificar` | Versões e comparação entre origem e destino | Não (só leitura) |
| `estrutura` | Migrações 0001–0009 no Railway e logins `oraculo_web`/`oraculo_importer`. A senha vai ao servidor já como verificador SCRAM. Depois entra com cada login e confere as permissões | Sim, no Railway. Exige `confirmar_destino` |
| `copiar` | Backup criptografado do Supabase, restauração no Railway (`db:restore`) e comparação (`db:compare`). Só termina com sucesso se o resultado for "equivalentes" | Sim, no Railway. Exige `confirmar_destino` e recusa destino com dados |

Garantias de todas as etapas:
- TLS `verify-full` com as CAs dos segredos. URLs com `?sslmode=` são recusadas.
- Não imprimem URLs, senhas nem linhas de dados.
- Os segredos só entram nos passos que os usam, nunca na instalação das dependências.
- O workflow tem permissão só de leitura no repositório e não roda duas vezes ao mesmo tempo.

Os mesmos scripts (`npm run db:migrate`, `db:backup`, `db:restore`, `db:compare`) continuam funcionando à mão, com `.env.migration.local`, para quem tiver um ambiente de manutenção.

### Ensaios (dados sintéticos)

Os ensaios usaram dois PostgreSQL 16 locais, cada um com TLS e CA própria. O destino imitava a imagem do Railway, com a CA num `root.crt` ao lado do certificado do servidor. Nenhum dado pessoal foi usado.

- **Scripts (10/12/2026):**
  - Backup truncado: nada confirmado, linhas-semente intactas.
  - Restauração real seguida da comparação: "Origem e destino são equivalentes" nas 24 tabelas, 9 migrações, 2 papéis e 100 permissões.
  - Segunda restauração: recusada.
  - App de produção apontado para o destino:
    - O dono recebe 200.
    - Sem cookie, outra conta ou cookie adulterado: login.
    - `DATABASE_CA_CERT` certa conecta; outra é recusada.
- **Etapas do workflow** (o script do workflow, rodado fora do GitHub):
  - `ca-railway` obteve exatamente o `root.crt` do servidor.
  - `estrutura`:
    - Sem `confirmar_destino`: recusada.
    - Normal: migrações aplicadas, logins criados e testados.
    - Repetida: nada aplicado de novo, senhas atualizadas.
  - URL com `sslmode`: recusada.
  - `copiar`: "equivalentes". Repetida: recusada.
  - `actionlint` e `shellcheck` sem avisos.

**Não** foram cobertos: a execução no GitHub Actions em si (instalação do cliente PGDG incluída), o login real no Google, um servidor do Railway, PostgreSQL 17/18 e o volume real dos seus dados.

---

## Fase 1 — Valores do dono (Supabase, só leitura)

No SQL Editor do Supabase:

```sql
select u.id as owner_user_id, i.provider_id as owner_google_sub
from auth.users u
join auth.identities i on i.user_id = u.id and i.provider = 'google'
where u.email = '<seu e-mail Google>';

-- conferência: deve devolver o mesmo UUID
select distinct requested_by from oraculo.sync_runs;

-- versão da origem
show server_version;
```

Guarde `owner_user_id` e `owner_google_sub` no gerenciador de senhas. Eles entram nas variáveis do app na Fase 7.

## Fase 2 — ⏸ Aprovação: criar o projeto e o Postgres no Railway

> Custo: o Railway cobra por uso. O README deste projeto registra "não habilitar cobranças ou planos pagos". Confira o plano antes de criar. Esta decisão é sua.

1. Criar o projeto e o serviço PostgreSQL com a **mesma major da origem ou uma mais nova**. O workflow recusa destino mais antigo.
2. Ativar o acesso público (TCP proxy) do Postgres e anotar host, porta e senha do `postgres`. Não colar esses valores no Git nem na conversa.

## Fase 3 — ⏸ Aprovação: ambiente e segredos no GitHub

1. Em **Settings → Environments**, criar `migracao-railway`, com esse nome exato. Se o workflow rodar antes, o GitHub cria um ambiente vazio com esse nome, e os segredos precisam estar **nele**:
   - Marcar *Required reviewers* com você mesmo, para que cada execução espere a sua aprovação.
   - Em *Deployment branches*, permitir só `main`.
2. Adicionar os segredos **nesse ambiente**, não no repositório:

   | Segredo | Valor |
   | --- | --- |
   | `SUPABASE_ADMIN_URL` | URI do **Session pooler** (IPv4; os runners do GitHub não têm IPv6), usuário `postgres.<ref>`, sem `?sslmode` |
   | `SUPABASE_CA_CERT` | Conteúdo do certificado em Database → Settings → SSL Configuration → Download Certificate |
   | `RAILWAY_ADMIN_URL` | `postgresql://postgres:<senha>@<host-do-proxy>:<porta>/railway`, sem `?sslmode` |
   | `RAILWAY_WEB_PASSWORD`, `RAILWAY_IMPORTER_PASSWORD` | Duas senhas diferentes, de 24 a 128 caracteres `[A-Za-z0-9_-.~]`, geradas no gerenciador de senhas. Guarde-as: entram nas URLs do app |
   | `BACKUP_PASSPHRASE` | Opcional. Senha para abrir o backup guardado como artefato. Guarde-a no gerenciador |
   | `RAILWAY_CA_CERT` | Preenchido na Fase 4 |

   Codifique caracteres especiais das senhas nas URLs (por exemplo, `@` vira `%40`).

## Fase 4 — CA do Railway (workflow `ca-railway`, só leitura)

Em **Actions → Migração para o Railway → Run workflow**, escolha a etapa `ca-railway` e aprove a execução.

Esta é a **única** conexão sem verificar o certificado. Ela é cifrada, mas depende de confiança no primeiro uso. O script só aceita a CA lida se ela assinar o certificado apresentado e se esse certificado cobrir o host.

Copie o bloco `BEGIN/END CERTIFICATE` do log para o segredo `RAILWAY_CA_CERT`. Se o painel do Railway tiver um shell no serviço, compare a impressão digital com `openssl x509 -noout -fingerprint -sha256 -in <arquivo root.crt>`. O caminho do arquivo segundo o README da imagem é `/var/lib/postgresql/data/certs/root.crt`.

Depois rode a etapa `verificar`. As diferenças são esperadas nesse momento: o destino ainda está vazio. Os dois bancos precisam conectar e a versão precisa ser compatível.

## Fase 5 — ⏸ Aprovação: estrutura no Railway (workflow `estrutura`)

Rode a etapa `estrutura` com `confirmar_destino` igual **só ao host** do proxy (por exemplo `nome.proxy.rlwy.net`): sem usuário, senha, porta ou `/railway`. Esse campo aparece na execução e não é secreto; o workflow recusa qualquer coisa que pareça URL. Ela altera só o banco novo.

O resultado esperado:
- "Aplicada" de 0001 a 0009.
- "Criado" para os dois logins.
- Duas linhas `OK` para os testes dos logins.

Repetir a etapa é seguro.

## Fase 6 — ⏸ Aprovação: cópia dos dados (workflow `copiar`)

Só lê o Supabase e escreve no Railway. A partir daqui, **não sincronize nem congele nada** no app antigo.

1. Rode a etapa `copiar` com `confirmar_destino`. Marque `guardar_backup` se quiser o arquivo criptografado como artefato por 30 dias, como ponto de retorno. Isso exige `BACKUP_PASSPHRASE`. O arquivo contém os seus dados, cifrados com AES-256.
2. A execução só fica verde se terminar com **"Origem e destino são equivalentes."** Diferenças em `permissões dos papéis do app` indicam um grant manual feito só no Supabase: revise antes de seguir.
3. Com a cópia confirmada, **apague o segredo `SUPABASE_ADMIN_URL`** do ambiente. Mantenha os segredos do Railway até terminar a Fase 8.

## Fase 7 — ⏸ Aprovação: deploy do app no Railway e redirect no Google

1. No Railway, criar um serviço a partir deste repositório GitHub, branch `main`. O Node 24 vem de `engines`/`.nvmrc`. Build: `npm run build`. Start: `npm run start` (`next start` usa a variável `PORT`).
2. Gerar o domínio público do serviço.
3. No Google Cloud, em **Google Auth Platform → Clients**, abrir o cliente Web que o Supabase usa:
   - Em *Authorized redirect URIs*, **adicionar** `https://<domínio>/auth/callback`. Não remover o redirect do Supabase ainda.
   - Se você não tiver o client secret, criar outro com *Add secret*.
   - Escopo: basta `openid`.
   - Em modo *Testing*, manter a sua conta como test user.
4. Variáveis do serviço (todas secretas, nenhuma `NEXT_PUBLIC_`):

   | Variável | Valor |
   | --- | --- |
   | `APP_ORIGIN` | `https://<domínio>`, exato |
   | `APP_TIMEZONE` | `America/Sao_Paulo` |
   | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Do cliente OAuth |
   | `AUTH_SESSION_SECRET` | Aleatório, com 32 caracteres ou mais (gerador do gerenciador de senhas) |
   | `OWNER_USER_ID`, `OWNER_GOOGLE_SUB` | Fase 1 |
   | `DATABASE_READ_URL` | `postgresql://oraculo_web:<RAILWAY_WEB_PASSWORD>@<domínio-privado>:5432/railway`, **sem** `sslmode` |
   | `DATABASE_SYNC_URL` | `postgresql://oraculo_importer:<RAILWAY_IMPORTER_PASSWORD>@<domínio-privado>:5432/railway`, **sem** `sslmode` |
   | `DATABASE_CA_CERT` | O mesmo PEM de `RAILWAY_CA_CERT`. Com ele o app verifica certificado e host |
   | `GOOGLE_DRIVE_FOLDER_ID` ou `SEASON_SOURCES_JSON`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `SOURCE_SEASON` | Os mesmos de hoje |

   Use o domínio privado do Postgres (variável `RAILWAY_PRIVATE_DOMAIN`). O certificado da imagem inclui esse nome. **Não** coloque a senha do `postgres` no serviço web.
5. Fazer o deploy.

## Fase 8 — Verificação depois da troca

1. Antes de sincronizar, rode `verificar` de novo (se `SUPABASE_ADMIN_URL` ainda existir) para confirmar "equivalentes".
2. Abrir `https://<domínio>`, entrar com Google e conferir Início, Álbuns, Top 50, Playoffs, Estatísticas e Histórico.
3. Fazer uma sincronização pelo botão Sincronizar e conferir em `/sincronizacao`.
4. Sair e conferir que `/` volta para o login.
5. Apagar do ambiente `migracao-railway` os segredos `RAILWAY_ADMIN_URL`, `RAILWAY_WEB_PASSWORD` e `RAILWAY_IMPORTER_PASSWORD`. O app já tem os valores de que precisa.

## Retorno (antes da Fase 9)

O Supabase não foi alterado, e o backup da Fase 6 (se guardado) também serve de retorno. A versão atual do código não fala mais com o Supabase Auth: voltar ao app antigo exige o commit anterior ao novo login. Sincronizações feitas no Railway depois da troca não existem no Supabase.

## Fase 9 — ⏸ Aprovação: desativar o Supabase (depois de alguns dias de uso estável)

1. Garantir um backup final do Supabase, guardado fora do GitHub: por exemplo, o artefato da Fase 6, baixado com a `BACKUP_PASSPHRASE` anotada.
2. No Google, remover o redirect do Supabase e o client secret antigo, se você criou um novo.
3. Pausar ou excluir o projeto Supabase.

Pendente: os backups recorrentes do banco no Railway. Hoje o `db:backup` roda à mão; um workflow agendado para ele seria um passo separado. O README da imagem também descreve backups opcionais (pgBackRest para armazenamento S3-compatível), que exigem bucket e podem gerar custo.
