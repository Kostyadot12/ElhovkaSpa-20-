# YClients Dashboard

## Обзор проекта
Fullstack JavaScript приложение для интеграции с YClients API. Позволяет просматривать записи клиентов, фильтровать их по различным критериям и получать детальную информацию о каждой записи.

## Технологии
- **Frontend**: React, TypeScript, Tailwind CSS, Shadcn UI
- **Backend**: Express.js, Node.js
- **API**: YClients REST API
- **Routing**: Wouter
- **State Management**: TanStack Query
- **Date Handling**: date-fns

## Структура проекта

### Frontend (`client/src/`)
- **pages/**: Страницы приложения
  - `dashboard.tsx` - главная панель с статистикой
  - `bookings.tsx` - список записей с фильтрацией
  - `not-found.tsx` - страница 404
  
- **components/**: Reusable компоненты
  - `app-sidebar.tsx` - боковое меню навигации
  - `theme-provider.tsx` & `theme-toggle.tsx` - поддержка темной/светлой темы
  - `stat-card.tsx` - карточки статистики
  - `booking-card.tsx` - карточка записи (grid view)
  - `bookings-table.tsx` - таблица записей (table view)
  - `booking-status-badge.tsx` - бейджи статусов
  - `booking-filters.tsx` - панель фильтров
  - `booking-detail-dialog.tsx` - модальное окно с деталями
  - `empty-state.tsx` - пустые состояния
  - `loading-skeleton.tsx` - скелетоны загрузки

### Backend (`server/`)
- `routes.ts` - API endpoints с rate limiting
- `yclients-service.ts` - сервис интеграции с YClients API
- `cache-service.ts` - кэширование данных с TTL
- `storage.ts` - in-memory хранилище (базовый шаблон)

### Shared (`shared/`)
- `schema.ts` - общие TypeScript типы и схемы данных

## API Endpoints (Планируемые)
- `GET /api/bookings` - получение записей с фильтрацией
- `GET /api/bookings/recent` - последние записи
- `GET /api/stats` - статистика по записям
- `GET /api/staff` - список сотрудников

## Переменные окружения
- `YCLIENTS_PARTNER_TOKEN` - Partner Token для авторизации в YClients API
- `YCLIENTS_COMPANY_ID` - ID компании в системе YClients

## Функциональность

### Реализовано (Frontend):
- ✅ Адаптивный дизайн с поддержкой темной/светлой темы
- ✅ Sidebar навигация
- ✅ Панель управления с карточками статистики
- ✅ Список записей (табличный и карточный вид)
- ✅ Фильтрация по дате, сотруднику, статусу
- ✅ Детальный просмотр записи в модальном окне
- ✅ Красивые состояния загрузки (skeleton screens)
- ✅ Пустые состояния
- ✅ Бейджи статусов (подтверждено, посещено, отменено, ожидает, не пришел)

### Дополнительно реализовано:
- ✅ Backend интеграция с YClients API
- ✅ Многоуровневое кэширование (1 мин - записи, 2 мин - статистика, 1 час - справочники)
- ✅ Rate limiting (30 req/min общий, 10 req/min для тяжелых запросов)
- ✅ Обработка ошибок с fallback значениями
- ✅ Логирование кэша (cache hits/misses)

### Оптимизация производительности:
- **Кэш TTL стратегия**:
  - Записи: 60 сек (часто меняются)
  - Статистика: 120 сек (вычисляется на основе записей)
  - Сотрудники: 3600 сек (редко меняются)
  - Услуги: 3600 сек (редко меняются)
- **Rate Limiting**:
  - Общий лимит: 30 запросов/минуту
  - Дорогие операции (/api/bookings, /api/stats): 10 запросов/минуту

## Дизайн система
Проект следует материальным принципам дизайна с акцентом на:
- Четкую визуальную иерархию
- Консистентные отступы (4px, 8px, 16px, 24px)
- Шрифты: Inter (UI), JetBrains Mono (код/числа)
- Адаптивную сетку для разных разрешений
- Интерактивные состояния (hover, active) через elevation system

## Типы записей (Booking Statuses)
- **confirmed** - запись подтверждена
- **attended** - клиент посетил
- **cancelled** - запись отменена
- **pending** - ожидает подтверждения
- **no-show** - клиент не пришел

## Команды разработки
- `npm run dev` - запуск development сервера (frontend + backend)
- Приложение доступно на порту 5000

## Архитектурные решения
- **Схема-первый подход**: все типы определены в `shared/schema.ts`
- **Компонентный подход**: модульные, переиспользуемые компоненты
- **TanStack Query**: автоматическое кэширование и управление состоянием
- **Elevation system**: единообразные hover/active эффекты через CSS утилиты
- **Semantic colors**: использование CSS-переменных для тем

## Следующие шаги
1. Реализация backend endpoints для работы с YClients API
2. Подключение frontend к backend через TanStack Query
3. Добавление обработки ошибок и loading states
4. Тестирование всех user journeys
