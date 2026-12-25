import { Assessment, Identification, SpeciesCandidate } from "./api";
import { LeafMark, WarningIcon } from "./icons";

const riskCopy = {
  unknown: "Нужно больше данных",
  low: "Состояние стабильное",
  medium: "Нужно внимание",
  high: "Требуется проверка",
};

type Props = {
  assessment: Assessment | null;
  identification: Identification | null;
  speciesConfirmed: boolean;
  confirming: boolean;
  onConfirm: (candidate: SpeciesCandidate | null) => Promise<void>;
};

const explanationSources: Record<string, string> = {
  deterministic: "Локальные правила",
  "deterministic-fallback": "Локальные правила после сбоя языковой модели",
  "llm-structured": "Языковая модель и проверка по правилам",
};

const evidenceSources: Record<string, string> = { image: "Фото", text: "Описание" };
const findingNames: Record<string, string> = {
  "leaf-yellowing": "пожелтение",
  "leaf-dark-spots": "тёмные участки или пятна",
  "leaf-tissue-damage": "повреждение ткани листа",
  "leaf-drop": "опадение листьев",
  "leaf-wilting": "увядание",
};

export function AssessmentPanel({ assessment, identification, speciesConfirmed, confirming, onConfirm }: Props) {
  const suggestions = identification && !speciesConfirmed && (
    <div className="species-suggestions">
      <div className="species-suggestions-heading">
        <div><span>Возможные виды</span><strong>{identification.needs_review || !identification.recognized
          ? "Не удалось уверенно определить вид" : "Подтвердите вид растения"}</strong></div>
        <small>{identification.model_version.startsWith("plantguard-mlp-")
          ? "PlantGuard MLP · локально"
          : identification.model_version.startsWith("plantnet") ? "широкий каталог" : "локальная модель"}</small>
      </div>
      <ol>
        {identification.candidates.filter(candidate => candidate.confidence > 0).map((candidate, index) => (
          <li key={candidate.species_code}>
            <div><span>{index + 1}</span><p><strong>{candidate.common_name}</strong><small>{candidate.scientific_name}</small></p></div>
            <button className="button button-outline" type="button" disabled={confirming} onClick={() => onConfirm(candidate)}>
              {confirming ? "Сохраняем…" : "Это оно"}
            </button>
          </li>
        ))}
      </ol>
      <button className="button button-outline" type="button" disabled={confirming} onClick={() => onConfirm(null)}>Ни один не подходит</button>
    </div>
  );
  if (!assessment) {
    return (
      <section className="assessment-panel assessment-empty">
        <LeafMark />
        <div>
          <p className="section-label">Состояние</p>
          <h2>{identification ? "Оценка состояния недоступна" : "Добавьте наблюдение"}</h2>
          <p>Фотография и описание помогут оценить видимые изменения.</p>
        </div>
        {suggestions}
      </section>
    );
  }

  // Earlier observations include the next action and footer in the saved text.
  const explanation = assessment.explanation
    .split(" Следующий шаг:")[0]
    .replace(/Это предварительная оценка по наблюдаемым признакам, а не диагноз специалиста\.$/, "")
    .replace(/Ограничения: не хватает описания изменений(?:; |\.)/g, (part) =>
      part.endsWith("; ") ? "Ограничения: " : "")
    .replace("; не хватает описания изменений", "")
    .trim();
  const actions = assessment.recommended_actions.filter(
    action => action !== "Описать замеченные изменения своими словами",
  );

  return (
    <section className={`assessment-panel risk-${assessment.risk_level}`}>
      <div className="assessment-heading">
        <div>
          <p className="section-label">Состояние</p>
          <span className="risk-tag"><WarningIcon />{riskCopy[assessment.risk_level]}</span>
        </div>
      </div>
      <p className="assessment-copy">{explanation}</p>
      {actions.length > 0 && (
        <div className="next-action">
          <LeafMark />
          <div>
            <span>Что сделать сейчас</span>
            <ol>
              {actions.map(action => <li key={action}>{action}</li>)}
            </ol>
          </div>
        </div>
      )}
      {assessment.explanation_source !== "stored" && (
        <details className="assessment-details">
          <summary>Как получена оценка</summary>
          {assessment.evidence.length > 0 && (
            <ul>
              {assessment.evidence.map(item => (
                <li key={`${item.source}:${item.code}`}>
                  {evidenceSources[item.source.split(":")[0]] ?? item.source} · {findingNames[item.code] ?? item.code}
                </li>
              ))}
            </ul>
          )}
          <p>Объяснение — {explanationSources[assessment.explanation_source] ?? assessment.explanation_source}</p>
          {identification?.model_version.startsWith("plantguard-mlp-") && (
            <p>Распознавание вида — MobileNetV2 + {identification.model_version}</p>
          )}
          <p>Версия правил — {assessment.policy_version}</p>
        </details>
      )}
      {suggestions}
    </section>
  );
}
