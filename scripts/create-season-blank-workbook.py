"""Generate the blank 2027 workbook (headers, validations, no data). Requires openpyxl."""
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "docs/templates/Oraculo_Musical_2027_cru.xlsx"
CONFIRMATION = ["Status", "Confirmado por", "Confirmado em", "Referência da confirmação"]
PILLARS = ["Construção Sonora", "Identidade & Personalidade", "Consistência & Narrativa", "Replay & Impacto"]

SHEETS = {
    "Albuns 2027": ["Rank", "Artista", "Álbum", "Nota", "Faixa", "Gênero", "País", "Fonte", "Nota Original",
                    *PILLARS, "Data da avaliação", "Ano de lançamento"],
    "Backlog": ["Ordem", "Artista", "Álbum", "Prioridade", "Fonte"],
    "Desempates mensais": ["Decisão", "Temporada", "Mês", "Regra", "Artista", "Álbum", "Nota original",
                           "Ordem no grupo", *CONFIRMATION],
    "Fechamentos mensais": ["Fechamento", "Temporada", "Mês", "Regra", "Versão base", "Hash do contexto",
                            *CONFIRMATION, "Corrige fechamento", "Justificativa"],
    "Repescagem": ["Temporada", "Mês de origem", "Artista", "Álbum", "Nota original", "Música 1", "Música 2",
                   "Música 3", "Nota da repescagem", "Data da repescagem", "Observação"],
    "Aberturas de conferência": ["Abertura", "Temporada", "Conferência", "Regra", "Versão base", "Hash do contexto",
                                 *CONFIRMATION, "Corrige abertura", "Justificativa"],
    "Confrontos": ["Jogo", "Fase", "Data prevista", "Data do confronto",
                   "Conferência A", "Seed A", "Artista A", "Álbum A", *(f"{p} A" for p in PILLARS), "Total A",
                   "Conferência B", "Seed B", "Artista B", "Álbum B", *(f"{p} B" for p in PILLARS), "Total B",
                   "Vencedor", "Critério", "Confirmado por", "Confirmado em", "Referência da confirmação", "Observação"],
    "Desempates de chave": ["Decisão", "Temporada", "Contexto", "Mês", "Regra", "Artista", "Álbum", "Nota considerada",
                            "Ordem no grupo", *CONFIRMATION],
    "Desempates Top 50": ["Decisão", "Temporada", "Regra", "Artista", "Álbum", "Nota original", "Melhor fase",
                          "Desempenho da fase", "Índice", "Ordem no grupo", *CONFIRMATION, "Substitui decisão"],
    "Envio Top 50": ["Envio", "Temporada", "Regra", "Versão base", "Hash do contexto", "Enviado em",
                     *CONFIRMATION, "Corrige envio", "Justificativa"],
}
LISTS = {
    "Status": "Pendente,Confirmada",
    "Conferência": "S1,S2",
    "Conferência A": "S1,S2",
    "Conferência B": "S1,S2",
    "Fase": "Conferência 1ª rodada,Conferência 2ª rodada,Quartas,Semifinal,Final",
    "Vencedor": "A,B",
    "Critério": "Nota /20,Replay & Impacto,Consistência & Narrativa,Seed,Nota original,Reescuta",
    "Contexto": "Terceiro lugar,Repescagem,Seeds S1,Seeds S2",
    "Melhor fase": "Sem fase,Repescagem,Conferência 1ª rodada,Conferência 2ª rodada,Quartas,Semifinais",
}
HEADER_FILL = PatternFill("solid", fgColor="E8E1D3")


def generate():
    workbook = Workbook()
    workbook.remove(workbook.active)
    for name, headers in SHEETS.items():
        sheet = workbook.create_sheet(name)
        sheet.append(headers)
        sheet.freeze_panes = "A2"
        for index, header in enumerate(headers, 1):
            cell = sheet.cell(row=1, column=index)
            cell.font = Font(bold=True)
            cell.fill = HEADER_FILL
            sheet.column_dimensions[get_column_letter(index)].width = max(12, min(32, len(header) + 4))
            if header in LISTS:
                validation = DataValidation(type="list", formula1=f'"{LISTS[header]}"', allow_blank=True)
                validation.add(f"{get_column_letter(index)}2:{get_column_letter(index)}1000")
                sheet.add_data_validation(validation)
    workbook.properties.creator = "Oráculo Musical"
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    workbook.save(TARGET)
    print(TARGET.relative_to(ROOT))


if __name__ == "__main__":
    generate()
