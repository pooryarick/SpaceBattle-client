# SpaceBattle Client

Браузерная игра и панель оператора для [сервера SpaceBattle](https://github.com/stwz13/SpaceBattle). Node.js раздаёт интерфейсы и проксирует запросы к игровому HTTP API. Сборка фронтенда и установка npm-пакетов не требуются.

Регистрация, вход в аккаунт и подбор соперника используют серверный модуль `Matchmaking`. Для серверных записей нужен `BattlePlaybackHost`, для панели оператора нужен `ServerDashboard`. [HTTP API SpaceBattle](https://github.com/stwz13/SpaceBattle/blob/b8a8b75c94a297be70ef95165a254912ebcac780/docs/architecture/07-http-and-client.md)

## Запуск локальной дуэли

Понадобятся Node.js 24, .NET SDK 10, PowerShell 7.2+, Python 3.10+ в `PATH` для сборки плагина коллизий и Docker в режиме Linux-контейнеров для выполнения программ игроков. Если репозитории ещё не скачаны, клонируйте их в соседние папки.

```powershell
git clone https://github.com/stwz13/SpaceBattle.git
git clone https://github.com/pooryarick/SpaceBattle-client.git
```

В первом терминале перейдите в корень репозитория `SpaceBattle`. Соберите комплект сервера в новый каталог и запустите его.

```powershell
docker info --format '{{.OSType}}'
docker pull python:3.12-alpine
docker pull node:22-alpine
python scripts/publish_spacebattle.py artifacts/matchmaking demo
$env:Server__Jwt__Secret = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:PlayerMatchmaking__Enabled = 'true'
$env:Server__Snapshots__RestoreOnStart = 'false'
$env:Server__Snapshots__SnapshotOnStop = 'false'
Set-Location artifacts/matchmaking
dotnet exec --runtimeconfig SpaceBattle.Http.runtimeconfig.json --additional-deps SpaceBattle.Http.deps.json UniversalHost.dll --serve modules/server.json --urls http://127.0.0.1:5000
```

Первая команда должна вывести `linux`. Для дуэли достаточно образа выбранного языка. Комплект `demo` уже включает профиль `full` и плагины для боя программ и записи. При повторном запуске используйте собранный каталог. Аккаунты по умолчанию сохраняются в `data/player-accounts` относительно рабочей папки процесса. [Запуск сервера и подключение пакетов](https://github.com/stwz13/SpaceBattle/blob/b8a8b75c94a297be70ef95165a254912ebcac780/docs/architecture/08-playbook.md)

Во втором терминале из корня репозитория клиента запустите Node.js.

```powershell
node server.mjs
```

| Интерфейс | Адрес |
| --- | --- |
| Игра | [127.0.0.1:5081/play/](http://127.0.0.1:5081/play/) |
| Дашборд при подключённом `ServerDashboard` | [127.0.0.1:5081/dashboard/](http://127.0.0.1:5081/dashboard/) |

Дашборд показывает HTTP-метрики, состояние процесса и число партий. Там же находятся нагрузочная лаборатория и раздел «Перенос». Локальный API панели доступен с loopback. Для подключения к удалённому API по HTTPS настройте на нём `Dashboard__AccessKey`, затем при входе в панель используйте имя `dashboard` и ключ как пароль. [Доступ, метрики и нагрузочная лаборатория](docs/19-server-dashboard.md)

Для уже запущенного сервера укажите его адрес перед запуском Node.js. Прокси слушает `127.0.0.1`, а `SPACEBATTLE_CLIENT_PORT` меняет его локальный порт.

```powershell
$env:SPACEBATTLE_API_URL = 'https://battle.example.com'
$env:SPACEBATTLE_CLIENT_PORT = '5081'
node server.mjs
```

## Бои программ игроков

1. Откройте игру в двух вкладках и зарегистрируйте по аккаунту в каждой. Логин содержит от 3 до 32 латинских букв, цифр, дефисов или символов подчёркивания. Для пароля нужно от 15 до 128 символов.
2. В обеих вкладках нажмите «Найти соперника». Сервер создаст общее лобби и укажет ID соперника. На экране «Программа» загрузите пример или собственный код на Python или JavaScript, затем вернитесь в лобби.
3. Один пилот выбирает флот и нажимает «Предложить правила». Оба подтверждают одну версию. После этого один из них нажимает «Начать бой».
4. Сервер запускает программы в Docker. Программа читает JSON состояния хода из stdin и пишет JSON приказа или `null` в stdout. После завершения боя в лобби появится кнопка «Смотреть запись». [Протокол программ и примеры](https://github.com/stwz13/SpaceBattle/blob/main/docs/10-player-programs.md)

Во вкладке «Аккаунт» можно отменить поиск, вернуться в найденное лобби или начать поиск новой партии. Если оператор уже выдал доступ к конкретной игре, нажмите «Войти по ID партии» или откройте полученную ссылку-приглашение. Для ручного создания локальной партии нужен настроенный `LocalGamesHost`.

Штатный набор правил локального стенда включает `battle-replay-v1`. При отправке JSON со штатными правилами боя клиент тоже добавляет этот пакет, если он доступен на сервере. В разделе «Повторы» можно загрузить запись завершённой партии, перемотать её, изменить скорость и скачать JSON. Сервер хранит историю в памяти процесса. Скачанную запись можно открыть из файла после перезапуска или без входа.

### Настройки боя через JSON

В лобби включите «Редактировать JSON правил». «Из текущей версии» открывает применяемые параметры и действия с раскрытыми серверными значениями по умолчанию. Для нового черновика «Подставить значения по умолчанию» берёт доступные значения из каталога плагинов. Состав флота, скорости, урон, лимиты и метеориты можно менять в форме или непосредственно в JSON. Флажки плагинов меняют массив `plugins`, а флажок «Метеориты» также включает или убирает `Battle.Meteors`.

Для точной настройки отредактируйте значения в `parameters` вручную. Поля со значениями вне выпадающего списка показывают «Задано в JSON». Например, можно задать следующие параметры вместе с остальными правилами флота.

```json
{
  "Ship.Speed": 3,
  "Shooting.Projectile": { "speed": 4, "damage": 1 },
  "Battle.Limits": { "battleRounds": 120, "projectileRounds": 15 },
  "Battle.Meteors": { "speed": 5, "intervalRounds": 4, "maxActive": 6 }
}
```

`Ship.Speed` задаёт скорость для объектов вида `Ship` без собственной скорости `Velocity`, `Shooting.Projectile` задаёт скорость и урон новых снарядов, а `Battle.Meteors` настраивает поле при выбранном пакете `meteors-v1`. После изменения отправьте новое предложение и подтвердите его с обеих сторон. [Редактор и наблюдение за боем](docs/20-web-client.md)

## Публикация DLL

Браузерной админки для загрузки DLL пока нет. Оператор публикует игровой плагин напрямую через `PUT /rule-library/plugins/{package}` на HTTP API сервера. Дашборд нужен только для мониторинга, лаборатории и переноса партий.

Для локальной проверки задайте токен и каталог хранения из корня репозитория сервера перед запуском.

```powershell
$env:Server__GamePlugins__AdminToken = Read-Host 'Задайте токен публикации DLL' -MaskInput
$env:Server__GamePlugins__Storage = Join-Path $PWD 'local-plugin-library'
./scripts/Start-LocalGame.ps1 -Dashboard
```

Во втором терминале из корня клиента соберите пример и отправьте DLL как тело запроса.

```powershell
dotnet build ../SpaceBattle/SpaceBattle/Examples/RepairPlugin/RepairPlugin.csproj -c Release
$dll = '../SpaceBattle/SpaceBattle/Examples/RepairPlugin/bin/Release/net10.0/RepairPlugin.dll'
$token = Read-Host 'Введите токен публикации DLL' -MaskInput
Invoke-WebRequest -Method Put -Uri 'http://127.0.0.1:5000/rule-library/plugins/repair@1' `
  -Headers @{ Authorization = "Bearer $token" } -ContentType 'application/octet-stream' -InFile $dll
Invoke-RestMethod 'http://127.0.0.1:5000/rule-library/plugins/repair@1'
```

Успешная публикация возвращает `201 Created`. Размер DLL ограничен 8 МиБ. Повторная публикация с тем же ID вернёт `409 Conflict`, поэтому следующей версии дайте новый ID, например `repair@2`. После публикации обновите список плагинов в редакторе правил. Для удалённой публикации используйте HTTPS. DLL исполняется в процессе сервера, поэтому загружайте сборки из доверенных источников. Плагины с отдельными зависимостями устанавливайте на сервер и регистрируйте по пути через `Server:GamePlugins:Packages`. [Контракт плагинов и подключение к партии](https://github.com/stwz13/SpaceBattle/blob/main/docs/09-command-plugins.md)

## Перенос партии на другой сервер

Локальный пример использует два процесса с одинаковыми версиями сервера и плагинов. На обоих задайте один общий ключ длиной от 32 символов, например из букв и цифр. На исходном сервере задайте отдельный токен оператора длиной от 32 символов. Получатель должен иметь те же пакеты, что и переносимая партия, и свободный ID партии.

1. В терминале получателя из корня репозитория сервера запустите API на порту 5002.

   ```powershell
   $env:ServerTransfer__SharedKey = Read-Host 'Задайте общий ключ переноса' -MaskInput
   ./scripts/Start-LocalGame.ps1 -Port 5002 -Game duel
   ```

2. В терминале источника укажите получателя и запустите API на порту 5000. В этом примере получатель уже собрал тот же клон, поэтому `-NoBuild` использует готовые сборки.

   ```powershell
   $env:ServerTransfer__SharedKey = Read-Host 'Введите тот же общий ключ' -MaskInput
   $env:ServerTransfer__OperatorToken = Read-Host 'Задайте токен оператора переноса' -MaskInput
   $env:ServerTransfer__Peers__backup = 'http://127.0.0.1:5002'
   ./scripts/Start-LocalGame.ps1 -Dashboard -Game duel -NoBuild
   ```

3. Запустите клиент, направленный на источник. Войдите по ID `duel` и начните бой. Пока партия идёт, откройте [раздел «Перенос»](http://127.0.0.1:5081/dashboard/#transfer). Введите токен оператора, нажмите «Показать партии и серверы», выберите `duel` и `backup`, затем нажмите «Перенести партию».
4. Откройте клиент с API получателя. Для второго локального клиента задайте `SPACEBATTLE_API_URL=http://127.0.0.1:5002` и `SPACEBATTLE_CLIENT_PORT=5082` в отдельном терминале перед `node server.mjs`. Войдите в `duel` с паролем, который напечатал получатель. Программы, закреплённые за текущим боем, входят в снимок партии.

Между устройствами используйте HTTPS и сертификат, которому доверяет источник. На получателе настройте сертификат Kestrel и запустите скрипт с `-ListenAddress 0.0.0.0 -Https`. В `ServerTransfer__Peers__backup` укажите сетевой HTTPS-адрес получателя с именем из сертификата. Учётные записи, доступ к партиям и ключи выпуска токенов настраиваются на каждом сервере. [Дашборд и сетевой перенос](docs/19-server-dashboard.md#перенос-партии-между-серверами) · [Что входит в снимок партии](https://github.com/stwz13/SpaceBattle/blob/main/docs/architecture/06-persistence.md#что-понадобится-на-получателе)

## Переезд всей установки

Для переезда со всеми активными партиями используйте штатный серверный хост с сохранением снимков. Локальный `Start-LocalGame.ps1` запускает временный стенд с отключёнными `SnapshotOnStop` и `RestoreOnStart`.

1. На исходном сервере включите `Server__SnapshotOnStop=true` и задайте устойчивый путь `Server__SnapshotPath`. Выполните штатную остановку и дождитесь завершения процесса и записи снимка. При остановке через API используйте `POST /operations/server/stop/soft` и токен `Server__Shutdown__OperatorToken` длиной от 32 символов.
2. Перенесите файл снимка, конфигурацию и учётные записи, версии DLL и зависимости, каталог опубликованных плагинов и архив результатов, если он подключён. Черновики программ в штатном хранилище живут в памяти, поэтому игрокам потребуется заново загрузить их для новых боёв.
3. На новом сервере настройте пути к файлам, Docker и нужные образы. Выставьте `Server__RestoreOnStart=true`, укажите перенесённый файл в `Server__SnapshotPath` и запустите сервер. Направьте клиент на новый `SPACEBATTLE_API_URL` и проверьте доступ к восстановленным партиям.

[Запуск штатного серверного хоста](https://github.com/stwz13/SpaceBattle/blob/main/docs/architecture/08-playbook.md) · [Снимки и архив](https://github.com/stwz13/SpaceBattle/blob/main/docs/architecture/06-persistence.md) · [Мягкая и жёсткая остановка](https://github.com/stwz13/SpaceBattle/blob/main/docs/architecture/07-http-and-client.md#управление-остановкой)

## Проверки

```powershell
node --test SpaceBattle/WebClient.Tests/*.test.mjs
```
