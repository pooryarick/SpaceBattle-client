# SpaceBattle Client

Браузерная игра и панель оператора для [сервера SpaceBattle](https://github.com/stwz13/SpaceBattle). Node.js раздаёт интерфейсы и проксирует запросы к игровому HTTP API. Сборка фронтенда и установка npm-пакетов не требуются.

## Запуск локальной дуэли

Понадобятся Node.js 24, .NET SDK 10, PowerShell 7.2+, Python 3.10+ в `PATH` для сборки плагина коллизий и Docker в режиме Linux-контейнеров для выполнения программ игроков. Если репозитории ещё не скачаны, клонируйте их в соседние папки.

```powershell
git clone https://github.com/stwz13/SpaceBattle.git
git clone https://github.com/pooryarick/SpaceBattle-client.git
cd SpaceBattle-client
```

В первом терминале запустите сервер из корня репозитория клиента. Если сервер лежит в другом месте, поменяйте `-ServerRoot`.

```powershell
docker info --format '{{.OSType}}'
docker pull python:3.12-alpine
docker pull node:22-alpine
./scripts/Start-LocalGame.ps1 -ServerRoot ../SpaceBattle -Dashboard
```

Первая команда должна вывести `linux`. Для дуэли достаточно образа выбранного языка. Скрипт собирает сервер и штатные плагины, запускает API на `http://127.0.0.1:5000` и печатает временные пароли для `alice` (`p1`) и `bob` (`p2`). Флаг `-Dashboard` включает сбор метрик и маршруты панели в том же процессе. Для одной только игры этот флаг можно опустить.

Во втором терминале из корня репозитория клиента запустите Node.js.

```powershell
node server.mjs
```

| Интерфейс | Адрес |
| --- | --- |
| Игра | [127.0.0.1:5081/play/](http://127.0.0.1:5081/play/) |
| Дашборд | [127.0.0.1:5081/dashboard/](http://127.0.0.1:5081/dashboard/) |

Дашборд показывает HTTP-метрики, состояние процесса и число партий. Там же находятся нагрузочная лаборатория и раздел «Перенос». Локальный API панели доступен с loopback. Для подключения к удалённому API по HTTPS настройте на нём `Dashboard__AccessKey`, затем при входе в панель используйте имя `dashboard` и ключ как пароль. [Доступ, метрики и нагрузочная лаборатория](docs/19-server-dashboard.md)

Для уже запущенного сервера укажите его адрес перед запуском Node.js. Прокси слушает `127.0.0.1`, а `SPACEBATTLE_CLIENT_PORT` меняет его локальный порт.

```powershell
$env:SPACEBATTLE_API_URL = 'https://battle.example.com'
$env:SPACEBATTLE_CLIENT_PORT = '5081'
node server.mjs
```

## Бои программ игроков

1. Откройте игру и нажмите «Создать партию». Введите логин `alice`, пароль из первого терминала и ID второго пилота `p2`. В новом лобби скопируйте ссылку из раздела «Приглашение». Во второй вкладке откройте ссылку и войдите как `bob` с его паролем.
2. На экране «Программа» выберите Python или JavaScript. Можно оставить пример в редакторе или вставить свою программу. В каждой вкладке нажмите «Загрузить программу», затем «Перейти в лобби».
3. В лобби один пилот выбирает флот и нажимает «Предложить правила». Если поле ID второго пилота пусто, укажите `p2` для `alice` или `p1` для `bob`. Оба пилота нажимают «Подтвердить правила» для одной и той же версии. После этого один нажимает «Начать бой», второй открывает «Перейти к бою».
4. Сервер запускает программы в Docker и выполняет полученные приказы. Программа читает JSON состояния хода из stdin и пишет JSON приказа или `null` в stdout. Клиент отображает состояние боя и итог по данным сервера. [Протокол программ и примеры](https://github.com/stwz13/SpaceBattle/blob/main/docs/10-player-programs.md)

На локальном стенде можно также войти по ID `duel` или создать ещё одну дуэль кнопкой «Новая партия» в лобби. Параметр `-Game duel,duel-2,duel-3` задаёт ID, доступные для входа с самого запуска. На сервере без локального расширения используйте ID партий, к которым оператор выдал доступ.

### Настройки боя через JSON

В лобби включите «Редактировать JSON», нажмите «Из формы флота» и «Добавить штатные пакеты». Для автоматического боя нужны пакет `automatic-program-battle-v1` и параметр `"Programs.Automatic": true`. Флажки в списке плагинов изменяют массив `plugins`. Например, чтобы настроить скорость, добавьте следующие поля в уже заполненный объект `parameters` и сохраните остальные настройки флота.

```json
{
  "Ship.Speed": 3,
  "Shooting.Projectile": { "speed": 4, "damage": 1 },
  "Battle.Meteors": { "speed": 5, "intervalSeconds": 4, "maxActive": 6 }
}
```

`Ship.Speed` задаёт скорость для объектов вида `Ship` без собственной скорости `Velocity`, `Shooting.Projectile` задаёт скорость и урон новых снарядов, а `Battle.Meteors` настраивает поле при выбранном пакете `meteors-v1`. После изменения отправьте новое предложение и подтвердите его с обеих сторон. [Редактор и наблюдение за боем](docs/20-web-client.md)

## Публикация DLL

Браузерной админки для загрузки DLL пока нет. Оператор публикует игровой плагин напрямую через `PUT /rule-library/plugins/{package}` на HTTP API сервера. Дашборд нужен только для мониторинга, лаборатории и переноса партий.

Для локальной проверки задайте токен и каталог хранения в терминале сервера перед запуском.

```powershell
$env:Server__GamePlugins__AdminToken = Read-Host 'Задайте токен публикации DLL' -MaskInput
$env:Server__GamePlugins__Storage = Join-Path $PWD 'local-plugin-library'
./scripts/Start-LocalGame.ps1 -ServerRoot ../SpaceBattle -Dashboard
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

1. В терминале получателя из корня клиента запустите API на порту 5002.

   ```powershell
   $env:ServerTransfer__SharedKey = Read-Host 'Задайте общий ключ переноса' -MaskInput
   ./scripts/Start-LocalGame.ps1 -ServerRoot ../SpaceBattle -Port 5002 -Game duel
   ```

2. В терминале источника укажите получателя и запустите API на порту 5000. В этом примере получатель уже собрал тот же клон, поэтому `-NoBuild` использует готовые сборки.

   ```powershell
   $env:ServerTransfer__SharedKey = Read-Host 'Введите тот же общий ключ' -MaskInput
   $env:ServerTransfer__OperatorToken = Read-Host 'Задайте токен оператора переноса' -MaskInput
   $env:ServerTransfer__Peers__backup = 'http://127.0.0.1:5002'
   ./scripts/Start-LocalGame.ps1 -ServerRoot ../SpaceBattle -Dashboard -Game duel -NoBuild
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
