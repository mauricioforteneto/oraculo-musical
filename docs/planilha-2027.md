# Planilha de 2027: abas do campeonato

Desenho das abas da planilha de 2027 para a repescagem, as conferências, a fase final e o Top 50. As regras estão em [regras-2027.md](campeonato/regras-2027.md). As instruções de preenchimento estão no [prompt do chat da temporada](prompts/chat-temporada-2027.md). [Modelo vazio](templates/Oraculo_Musical_2027_cru.xlsx), gerado por `python3 scripts/create-season-blank-workbook.py`.

## Abas

| Aba | Granularidade | Situação no app |
|---|---|---|
| Albuns 2027, Backlog | uma avaliação ou item | importadas |
| Desempates mensais, Fechamentos mensais | grupo de empate ou fechamento | importadas (regra `2027-monthly-1`) |
| Repescagem | um 3º colocado | próxima entrega |
| Aberturas de conferência | uma confirmação de campo e seeds de S1 ou S2 | próxima entrega |
| Confrontos | um jogo, previsto ou realizado | próxima entrega |
| Desempates de chave | 3º lugar, repescagem e seeds | próxima entrega |
| Desempates Top 50 | um grupo na última vaga, no mesmo formato de 2026 | próxima entrega para 2027 |
| Envio Top 50 | o fechamento no envio ao AOTY | próxima entrega |

O app atual ignora as abas que ainda não importa. A planilha pode ter todas as abas desde janeiro.

## Decisões de desenho

- **Confirmações.** Repetem o padrão das abas existentes: `Status` (`Pendente`/`Confirmada`), `Confirmado por`, `Confirmado em` e `Referência da confirmação`. Correções são linhas novas com `Corrige …` e `Justificativa`.
- **Aberturas de conferência e Envio Top 50.** Seguem o modelo de Fechamentos mensais: `Versão base` e `Hash do contexto` vêm do app e fixam um snapshot imutável. A abertura trava os meses da conferência. O envio fixa o Top 50 sem depender da hora de cada avaliação.
- **Empates só pelo 3º lugar.** Ficam em `Desempates de chave`, contexto `Terceiro lugar`, e não em Desempates mensais. Isso mantém válida a regra `2027-monthly-1` que já está no app, onde uma decisão em empate sem efeito nas vagas fica marcada como inválida. Quando um empate na 2ª vaga já ordena o grupo, o 3º colocado sai dessa decisão.
- **Confrontos.**
  - IDs fixos: `S1-R1-n`, `S1-R2-n`, `S2-R1-n`, `S2-R2-n`, `Q1`–`Q4`, `SF1`, `SF2` e `FINAL`.
  - O lado A tem sempre o melhor seed. O seed é sempre o original na conferência. Na fase final, se forem iguais, o lado A é S1.
  - `Vencedor` é `A` ou `B`, nunca o nome do disco.
  - Pilares do confronto de 0 a 5 por lado. `Total` só serve de conferência.
  - A confirmação só é exigida quando o `Critério` é `Reescuta`.
- **Versões de regra.** `2027-monthly-1` (mensal), `2027-chave-1` (repescagem, conferências, fase final e desempates de chave) e `2027-top50-1` (Top 50).
