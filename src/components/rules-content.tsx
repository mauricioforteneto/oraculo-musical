import { MONTHLY_RULES } from "@/lib/seasons/definitions";
import { CUTOFF_UTC, RULES_VERSION } from "@/lib/competition/rules";
import { TOP50_BONUSES, TOP50_RULES_VERSION } from "@/lib/competition/top50";
import { SeasonLink as Link } from "./season-context";
import styles from "./season-pages.module.css";

function plain(text: string) { return text.replace(/\*\*/g, "").replace(/`/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"); }
function Document({ text }: { text: string }) {
  const blocks = text.split(/\n\s*\n/);
  return <div className={styles.document}>{blocks.map((block, index) => {
    const value = plain(block.trim());
    if (value.startsWith("#")) return <h3 key={index}>{value.replace(/^#+\s*/, "")}</h3>;
    if (value.startsWith("- ")) return <ul key={index}>{value.split("\n").map((line, i) => <li key={i}>{line.replace(/^-\s*/, "")}</li>)}</ul>;
    if (/^\d+\. /.test(value)) return <ol key={index}>{value.split("\n").map((line, i) => <li key={i}>{line.replace(/^\d+\.\s*/, "")}</li>)}</ol>;
    return <p key={index}>{value}</p>;
  })}</div>;
}
export function RulesContent({ year, originalText, consolidatedText }: { year: number; originalText: string; consolidatedText?: string }) {
  const monthly = year === 2027;
  const sections = monthly ? [
    { id: "elegibilidade", title: "Quem participa", text: `Lançamentos de ${year} com avaliação original concluída entre janeiro e novembro de ${year}. Avaliações concluídas em dezembro concorrem somente ao Top 50. Discos de outros anos continuam no catálogo e no ranking anual.` },
    { id: "classificacao", title: "Como classificar", text: `${MONTHLY_RULES.slotsPerMonth} vagas por mês, de janeiro a novembro, pelas maiores notas originais: ${MONTHLY_RULES.slotsPerMonth * 11} vagas diretas. O mês é definido pela conclusão da avaliação; vagas vazias não são redistribuídas. O terceiro colocado de cada mês vai para a repescagem, que dá mais 2 vagas.` },
    { id: "desempates", title: "Empates e reescuta", text: "Empates que alterem quem ocupa uma vaga ou o terceiro lugar do mês exigem reescuta e decisão registrada na planilha, com o grupo completo, ordem e confirmação. Notas originais permanecem preservadas." },
    { id: "calendario", title: "Calendário e formato", text: `Meses completos no fuso ${MONTHLY_RULES.timezone}. Julho, podendo se estender a agosto: conferência do 1º semestre (janeiro a junho). Corte em 30/11. Início de dezembro: repescagem em playlist, três músicas por disco, nota /20. Dezembro: conferência do 2º semestre, quartas cruzadas entre as conferências, semifinais e final. Confrontos avaliam o disco inteiro, quatro pilares de 0 a 5; empate decidido por Replay & Impacto, Consistência & Narrativa e seed, como em 2026. Caminhos fixos: os primeiros seeds das conferências só se encontram na final.` },
    { id: "top50", title: "Top 50", text: "Somente lançamentos de 2027, sem nota mínima. Campeão e vice em 1º e 2º; as outras 48 vagas seguem o índice nota original + bônus da fase mais avançada, atualizado ao longo do ano: repescagem +1, 1ª rodada da conferência +8, 2ª rodada ou bye +10, quartas +12, semifinais +14. A lista fecha quando é enviada ao Year-End do AOTY." },
    { id: "pendencias", title: "Ainda em definição", text: "Datas de cada jogo, início da contagem do bônus e ordem dos finalistas se o envio ao AOTY ocorrer antes da final. Repescagem, conferências, fase final e Top 50 competitivo são uma próxima entrega." },
  ] : [
    { id: "elegibilidade", title: "Avaliação e classificação", text: "Ranking anual por nota original, independente de bônus e promoções competitivas. Notas originais são preservadas. Participantes e seeds do campeonato vêm da fonte de corte e do snapshot confirmado." },
    { id: "classificacao", title: "Corte e chave", text: `Corte exclusivo: ${new Date(CUTOFF_UTC).toLocaleString("pt-BR", {timeZone:"America/Sao_Paulo"})}, no fuso de São Paulo. De 24 a 32 participantes: 32−N byes e N−16 jogos. Um único reseeding após a primeira rodada; depois, caminhos fixos até a final.` },
    { id: "desempates", title: "Top 50 vigente", text: `Regra ${TOP50_RULES_VERSION}: vagas reservadas dinamicamente aos sobreviventes; eliminados entram pelo índice. Campeão e vice ficam em primeiro e segundo. Bônus não cumulativos: Repescagem +${TOP50_BONUSES.rep}, Play-in +${TOP50_BONUSES.playin}, Pré-playoff +${TOP50_BONUSES.pre}, primeira rodada +${TOP50_BONUSES.first}, oitavas +${TOP50_BONUSES.roundOf16}, quartas +${TOP50_BONUSES.quarters}, semifinais +${TOP50_BONUSES.semis}.` },
    { id: "calendario", title: "Desempates e evidência", text: "Eliminados da mesma fase são ordenados pelo seed original. Empate irredutível no corte residual exige decisão explícita válida em Desempates Top 50. Resultados ambíguos e contradições da fonte ficam sinalizados; nenhum vencedor é presumido." },
    { id: "pendencias", title: "Limites e pendências", text: "Resultados /20, Late Challenger, métricas anuais oficiais e reprodução algorítmica geral das fases históricas continuam fora do recorte confirmado. As fases encerradas são apresentadas como evidências da fonte." },
  ];
  return <div className={styles.stack}>
    <p><strong>{monthly ? "Em preparação" : "Regulamento vigente"}</strong> — {monthly ? MONTHLY_RULES.version : `${RULES_VERSION} e ${TOP50_RULES_VERSION}`}</p>
    <nav className={styles.index} aria-label="Índice das regras">{sections.map(section => <a href={`#${section.id}`} key={section.id}>{section.title}</a>)}<a href="#texto-integral">Regulamento completo</a><a href="#alteracoes">Histórico</a></nav>
    {sections.map(section => <section id={section.id} key={section.id} className={styles.ruleSection}><h2>{section.title}</h2><p>{section.text}</p></section>)}
    <section id="texto-integral" className={styles.ruleSection}><h2>Regulamento completo</h2>
      {!monthly && consolidatedText && <details className={styles.disclosure}><summary>Ler o regulamento vigente consolidado de 2026</summary><p>Confirmado: consolidação dos adendos aprovados. Prevalece nos pontos que substituíram o texto original.</p><Document text={consolidatedText} /></details>}
      <details className={styles.disclosure}><summary>{monthly ? "Ler as definições de 2027 e seus pontos pendentes" : "Ler o texto original e os adendos de 2026"}</summary>
        {!monthly && <p>Registro histórico preservado. As disposições substituídas pelos adendos não prevalecem sobre o resumo vigente acima, especialmente a ordenação do Top 50.</p>}
        <Document text={originalText} />
      </details>
    </section>
    <section id="alteracoes" className={styles.ruleSection}><h2>Histórico de alterações</h2>{monthly ? <ul><li><strong>Confirmado:</strong> seleção mensal, elegibilidade, desempate por reescuta, vagas vazias e fechamento pela planilha.</li><li><strong>09/12/2026:</strong> dezembro fora da classificação, repescagem dos terceiros colocados, conferências semestrais, quartas cruzadas e confrontos /20.</li><li><strong>10/12/2026:</strong> desempate dos confrontos como em 2026, caminhos fixos das semifinais e conferência de julho podendo se estender a agosto.</li><li><strong>10/12/2026:</strong> Top 50 só com lançamentos de 2027, ranking contínuo por nota + bônus, sem mínimo, fechado no envio ao AOTY.</li><li><strong>Em aberto:</strong> datas de cada jogo, início da contagem do bônus e finalistas antes do envio.</li></ul> : <ul>
      <li>27/09/2026: texto original dos 22 tópicos, preservado como histórico.</li><li>28/09/2026: adendo aprovado de corte, congelamento, participantes, seeds e chave.</li><li>27/10/2026: {TOP50_RULES_VERSION} substitui as disposições anteriores de reservas e ordenação do Top 50 nos pontos conflitantes.</li>
    </ul>}</section>
    <div className={styles.intro}><Link href="/playoffs">Consultar campeonato de {year}</Link><Link href="/albuns">Consultar álbuns de {year}</Link></div>
  </div>;
}
