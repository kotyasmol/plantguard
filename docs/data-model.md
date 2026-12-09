# Модель данных PlantGuard

PostgreSQL хранит долговременное состояние приложения. Изображения размещаются отдельно в объектном хранилище; в таблице `photos` остаются только ключ объекта, контрольная сумма и технические метаданные.

```mermaid
erDiagram
    PLANTS ||--o{ OBSERVATIONS : contains
    PLANTS ||--o{ CARE_EVENTS : records
    OBSERVATIONS ||--o{ PHOTOS : includes
    OBSERVATIONS ||--o{ ASSESSMENTS : produces
    ASSESSMENTS o|--o{ ASSESSMENTS : supersedes

    PLANTS {
        uuid id PK
        string nickname
        string species_scientific_name
        string species_common_name
        string species_status
    }
    OBSERVATIONS {
        uuid id PK
        uuid plant_id FK
        text description
        json identification
        decimal humidity_pct
        decimal temperature_c
        timestamptz observed_at
    }
    PHOTOS {
        uuid id PK
        uuid observation_id FK
        string storage_key UK
        string media_type
        bigint size_bytes
        string checksum_sha256
    }
    CARE_EVENTS {
        uuid id PK
        uuid plant_id FK
        string action_type
        text notes
        timestamptz performed_at
    }
    ASSESSMENTS {
        uuid id PK
        uuid observation_id FK
        uuid previous_assessment_id FK
        string status
        decimal identification_confidence
        string finding_code
        decimal finding_confidence
        string risk_level
        string model_version
    }
```

## Инварианты

- вид растения может оставаться неподтверждённым;
- влажность ограничена диапазоном от 0 до 100%, температура — от −50 до 70 °C;
- уверенность моделей хранится в диапазоне от 0 до 1;
- удаление растения каскадно удаляет его наблюдения и события ухода;
- удаление наблюдения удаляет связанные фотографии и оценки;
- удаление предыдущей оценки не удаляет следующую, а очищает ссылку на предшественника;
- ключ фотографии уникален, размер положителен, SHA-256 содержит 64 символа.

Миграция `0007_environment_limits` добавляет `plants.environment_limits`. JSON хранит четыре границы диапазонов. Для существующих растений `NULL` означает общие пороги.

Миграция `0008_reading_corrections` назначает замерам начальную версию 1. При правке строка замера блокируется, прежние значения сохраняются в `reading_corrections`, а номер текущей версии увеличивается в той же транзакции. Первичный ключ истории состоит из `reading_id` и номера заменённой версии. Удаление замера каскадно удаляет его историю.

Каждое растение связано с владельцем через `plants.owner_id`. Миграция `0005_environment_alerts` добавляет две дочерние таблицы с каскадным удалением по `plant_id`.

| Таблица | Содержание |
| --- | --- |
| `environment_readings` | Время измерения, температура и влажность. Хотя бы один показатель обязателен. Индекс по растению и времени используется для истории показаний. |
| `plant_alerts` | Уникальный строковый `event_id`, код предупреждения, уровень серьёзности, время события и необязательное время прочтения. API использует отдельный UUID записи для отметки о прочтении. |

## Миграции

Применить актуальную схему к локальной базе:

```bash
make db-upgrade
```

Откатить последнюю миграцию в среде разработки:

```bash
make db-downgrade
```

Проверить полный цикл на отдельной одноразовой базе:

```bash
make test-migrations
```

Проверка выполняет применение, сравнение миграции с ORM, вставку связанных записей, каскадное удаление, откат и повторное применение схемы.
