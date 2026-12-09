# История работ над уведомлениями

| Дата | Что сделано | Коммиты | Файлы |
| --- | --- | --- | --- |
| 2026-11-27 | Добавлено хранение ручных показаний и алертов, подготовлена обратимая миграция и проверки схемы и каскадов. | `ce8c3ea` — `feat: add environment reading and alert storage` | `database/models.py`, `alembic/versions/0005_environment_alerts.py`, `migration_test.py`, `tests/test_database_models.py` в `services/api`. |
| 2026-11-27 | Добавлен приём ручных показаний с проверкой владельца и транзакционной записью события в outbox. | `965e3b6` — `feat: accept manual environment readings` | `plant_history.py`, `schemas.py`, `test_plant_history_api.py` |
| 2026-11-27 | Добавлена история последних показаний по растению с ограничением числа записей. | `feat: expose recent environment readings` | `plant_history.py`, `test_plant_history_api.py` |
| 2026-11-27 | Добавлен обработчик событий ksqlDB с сохранением алертов и защитой от повторной доставки. | `feat: consume plant alerts from Kafka` | `alert_consumer.py`, `test_alert_consumer.py` |
| 2026-11-27 | Подключён процесс обработки алертов в обоих окружениях Compose. | `build: run the alert consumer in compose` | `compose.yaml`, `deploy/compose.production.yaml` |
| 2026-11-27 | Добавлен список уведомлений владельца с фильтром непрочитанных. | `feat: list plant alerts` | `alerts.py`, `main.py`, `schemas.py`, `test_plant_history_api.py` |
| 2026-11-27 | Добавлена отметка о прочтении с сохранением времени первого прочтения. | `feat: acknowledge plant alerts` | `alerts.py`, `test_plant_history_api.py` |
| 2026-11-28 | Добавлены счётчик непрочитанных, список уведомлений и отметка о прочтении в веб-интерфейсе. | `feat: show and acknowledge plant alerts` | `App.tsx`, `Sidebar.tsx`, `AlertList.tsx`, `api.ts`, `styles.css`, `App.test.tsx` |
| 2026-11-28 | Добавлены ручной ввод температуры и влажности и график последних показаний в карточке растения. | `feat: record and chart environment readings` | `EnvironmentPanel.tsx`, `EnvironmentPanel.test.tsx`, `App.tsx`, `PlantWorkspace.tsx`, `api.ts`, `styles.css` |
| 2026-11-28 | Расширена потоковая проверка: отправка показания по HTTP, получение предупреждения и отметка о прочтении. | `test: verify environment alerts end to end` | `Makefile`, `deploy/compose.test-streams.yaml`, `scripts/test_stream_processing.py` |
| 2026-11-28 | Описаны сценарий в карточке растения, четыре маршрута API, хранение и обработка событий. | `docs: document the environment alert workflow` | `README.md`, `docs/api.md`, `docs/architecture.md`, `docs/data-model.md`, `docs/roadmap.md` |
| 2026-11-28 | Добавлен браузерный сценарий регистрации, двух наблюдений, оценки и динамики с отдельным заданием CI. | `test: cover repeated observations in Chromium` | `e2e/`, `.github/workflows/ci.yml`, `package.json`, `package-lock.json`, `docs/testing.md` |
| 2026-11-28 | Добавлены интервалы полива и подкормки с расчётом следующего срока по последнему событию ухода. | `feat: calculate care schedules from plant history` | `0006_care_intervals.py`, `models.py`, `schemas.py`, `plant_history.py`, `migration_test.py`, `test_plant_history_api.py`, `docs/api.md` |
| 2026-11-28 | На карточке растения можно настроить интервалы, увидеть ближайший срок и записать полив или подкормку. | `feat: show care reminders on plant cards` | `App.tsx`, `App.test.tsx`, `CareReminders.tsx`, `api.ts`, `README.md` |
| 2026-11-28 | Добавлен мобильный браузерный тест расписания ухода с проверкой срока по фактическому поливу и сохранения настроек. | `test: verify mobile care reminders in Chromium` | `e2e/care-reminders.spec.ts`, `docs/testing.md` |
| 2026-11-29 | Добавлено обновление счётчика уведомлений в открытой карточке растения и при возвращении на вкладку. | `feat: refresh plant alerts while the workspace is open` | `App.tsx`, `App.test.tsx`, `api.ts`, `docs/architecture.md` |
| 2026-11-29 | На локальном Docker-стенде в Chromium проверен полный путь уведомления. После ввода влажности 8% счётчик обновился через 30,0 с (один прогон). После отметки и перезагрузки страницы уведомление осталось прочитанным. | `docs: record the alert workflow rehearsal` | `docs/contributions/batin.md` |
| 2026-11-29 | У каждой точки графика показаны значение с единицей измерения, дата и время. Длинную историю можно прокручивать по горизонтали. | `feat: label environment chart readings` | `EnvironmentPanel.tsx`, `EnvironmentPanel.test.tsx`, `styles.css` |
| 2026-11-29 | Исправлен контраст кнопки «Отметить прочитанным» в уведомлениях. | `fix: improve alert acknowledgement button contrast` | `AlertList.tsx`, `App.test.tsx` |
| 2026-11-29 | Добавлены переход из уведомления к замеру, индивидуальные диапазоны, сводка «Сегодня» и сравнение снимков из двух наблюдений. | `feat: add plant alert drill-down, daily overview and photo comparison` | `alerts.py`, `plant_history.py`, `0007_environment_limits.py`, `01-init.sql`, `Today.tsx`, `EnvironmentPanel.tsx`, `Timeline.tsx` и тесты |
| 2026-12-02 | Добавлены выбор периода истории, таблица замеров и выгрузка выбранных данных в CSV. | `feat: filter and export plant reading history` | `plant_history.py`, `api.ts`, `EnvironmentPanel.tsx`, `ReadingHistory.tsx`, тесты API и интерфейса |
| 2026-12-02 | Переведены замеры на временную шкалу, добавлены отметки полива и подкормки с комментариями. | `feat: show plant care on the reading timeline` | `ReadingChart.tsx`, `EnvironmentPanel.tsx`, `App.tsx`, `styles.css`, тесты Vitest и Chromium |
| 2026-12-02 | Добавлены исправление замеров, история версий и отображение исходного значения в уведомлениях. | `feat: correct environment readings with version history` | `ReadingEditor.tsx`, `ReadingHistory.tsx`, `alerts.py`, `plant_history.py`, миграция `0008`, тесты API, Vitest и Chromium |
| 2026-12-03 | Добавлены выбор точки на графике и последовательный просмотр совпадающих замеров. | `fix: clarify overlapping reading points` | `ReadingChart.tsx`, `styles.css`, `EnvironmentPanel.test.tsx` |
| 2026-12-03 | Увеличен шаг между точками графика и добавлены временные подписи под каждой точкой. | `fix: space reading chart points evenly` | `ReadingChart.tsx`, `EnvironmentPanel.test.tsx`, `README.md` |
| 2026-12-09 | Добавлен отказ от предложенного вида, сохранён ручной выбор при повторном анализе. Оценки локальной модели откалиброваны и проверены на 410 тестовых снимках. | `feat: calibrate species scores and support rejecting suggestions` | `AssessmentPanel.tsx`, `App.tsx`, `api.ts`, `plant_history.py`, `identification.py`, `calibrate_species_identifier.py`, отчёт и тесты |
| 2026-12-09 | Сохранены варианты вида при повторном открытии карточки, добавлены повторная съёмка после отказа и проверка выбора по второму фото в Chromium. | `feat: resume species review and retry with another photo` | миграция `0009`, `plant_history.py`, `App.tsx`, `PlantWorkspace.tsx`, тесты API и `plant-history.spec.ts` |

## В планах

- Проверка сценария ухода на командной демонстрации.
