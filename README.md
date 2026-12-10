# Oráculo Musical

Aplicação web pessoal, confortável no celular, para consultar avaliações de álbuns, ranking anual Top 50, campeonato, estatísticas e histórico de publicações.

**Estado: acesso, sincronização e restauração validados localmente.** Login Google (então via Supabase), banco hospedado, leitura privada do Drive, publicação transacional e repetição idempotente foram exercitados com a fonte pessoal. Backup criptografado e restauração isolada conferiram. A navegação foi dividida em páginas de consulta e operação; o backlog está temporariamente oculto, com os dados preservados. O usuário dispensou por ora os ensaios com segunda conta e pasta de teste; configuração hospedada e critérios de publicação ainda pendem. Dados pessoais permanecem fora do Git.

## Fluxo aprovado

Excel versionado em pasta privada do Google Drive → sincronização solicitada pelo usuário → validação e persistência em PostgreSQL → telas de consulta.

- A fonte é atualizada fora do aplicativo. O aplicativo não edita avaliações nem escreve no Drive.
- O botão Sincronizar solicita uma importação; não permite enviar notas ou resultados.
- Rankings seguem o regulamento confirmado. Divergências com a fonte aparecem no relatório.
- Notas originais, revisões, promoção 80*, scores e seeds são conceitos separados.
- Nenhuma chamada a LLM ou agente faz parte da operação.

## Documentação

| Documento | Conteúdo |
| --- | --- |
| [Especificação](docs/spec.md) | Experiência, requisitos e critérios do MVP |
| [Descoberta da fonte](docs/source-discovery.md) | Estrutura observada, limitações e divergências |
| [Arquitetura](docs/architecture.md) | Módulos, infraestrutura, segurança e recuperação |
| [Modelo de dados](docs/data-model.md) | Entidades, identidade, proveniência e histórico |
| [Integrações](docs/integrations.md) | Drive, Last.fm, AOTY e contratos internos |
| [Histórico de versões](docs/version-history.md) | Comparação de publicações, antes/depois, ausências e reaparecimentos |
| [Estatísticas do acervo](docs/statistics.md) | Página privada, contagens, médias e exploração por gênero, país e artista |
| [Top 50 vigente](docs/top50-2026.md) | Regra 2026-top50-2, reservas dinâmicas e mensagem para o chat gerador |
| [Regulamento 2026](docs/campeonato/regras-2026.md) | Os 22 tópicos fornecidos, preservados |
| [Decisões](docs/decisions.md) | Confirmados, propostas e 14 pendências do regulamento |
| [Backlog](docs/backlog.md) | Ordem de implementação e testes de aceite |
| [Setup e operação](docs/setup.md) | Executar localmente, configurar acesso e aplicar migrações |
| [Migração para o Railway](docs/migracao-railway.md) | Login Google direto, cópia verificada do banco e etapas com aprovação |
| [Capas dos álbuns](docs/artwork.md) | Busca gratuita, revisão manual, retomada e migração de ativação |
| [Navegação e páginas](docs/navigation.md) | Rotas, menu mobile, detalhes, filtros e backlog oculto |
| [Identidade visual](docs/design-system.md) | Tema escuro, componentes e padrões visuais |

A página privada `/estatisticas` explora os gêneros, países e artistas da versão publicada atual. Cada gênero informado conta separadamente; as médias usam notas originais disponíveis. Não requer nova planilha ou integração.

A página privada `/historico` compara publicações importadas de álbuns e resultados dos Playoffs com a anterior disponível. Inclui busca, antes/depois, proveniência e filtro de posições/índices, preservando os registros originais.

A estrutura e as responsabilidades de cada página estão em [Navegação e páginas](docs/navigation.md). Sincronização e operação do corte ficam em `/sincronizacao`.

As capas de Início, Álbuns e avaliação são buscadas no MusicBrainz e Cover Art Archive após sincronizar, com preenchimento e revisão manual. A ativação requer a migração `0006`; consulte [Capas dos álbuns](docs/artwork.md).

O Top 50 reconhece decisões explícitas na aba `Desempates Top 50`, com validação do grupo completo, contexto e confirmação. Requer a migração `0008`; consulte [Desempates manuais](docs/top50-manual-decisions.md). Observações e posições preenchidas não substituem essa tabela.

## Preparação local

Requer Node.js 24 (versão fixada em `.nvmrc`). Use `npm ci` e `npm run dev`; no PowerShell com scripts desabilitados, use `npm.cmd`. Abra http://localhost:3000, igual ao `APP_ORIGIN`. Em desenvolvimento no loopback, `.private/source-preview.json` permite consultar a prévia local privada; fora desse caso, sem credenciais o acesso permanece fechado. Nenhum dado fictício é apresentado como acervo pessoal.

Verificações: `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run test:e2e` `npm run test:layout` e `npm run build`. A integração local usa PostgreSQL WASM isolado (PGlite); CI está configurada para PostgreSQL 17 descartável. Os testes E2E verificam acesso HTTP; o ensaio `test:layout` usa Chromium local e componentes com fixtures sintéticas, sem credenciais de produção.

Top 50: a regra `2026-top50-2` reserva vagas aos sobreviventes e inclui eliminados pelo índice, com campeão e vice protegidos em 1º/2º. O painel recalcula pelos resultados publicados e sinaliza diferenças das colunas derivadas do XLSX. Próxima verificação: conferir o novo painel hospedado e a próxima planilha produzida pelo chat; a ordem segue provisória e fatos contraditórios ou empates na última vaga exigem resolução. A cópia externa e a rotação do backup ainda pendem. Não habilitar cobranças ou planos pagos.

Dados reais, exportações, dumps e credenciais ficam fora do Git. Evidências locais de descoberta, se presentes, ficam em `.private/`, ignorada pelo Git. Acesso pelo conector usado na descoberta não fornece credenciais para a aplicação hospedada.
