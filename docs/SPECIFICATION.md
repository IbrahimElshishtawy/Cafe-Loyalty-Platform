# Cafe Loyalty Platform
## Business Analysis, System Design & Visual Engineering Specification

**Project Type:** Multi-Tenant Cafe Loyalty SaaS Platform  
**Version:** 1.0 — Business & Technical Foundation  
**Platforms:** Flutter Mobile App + Web Admin Dashboard + Backend API  
**Business Model:** SaaS subscription for cafes

---

# 1. Executive Summary

Cafe Loyalty Platform هو نظام رقمي لإدارة ولاء العملاء للكافيهات، يتيح لكل كافيه إنشاء عضوية رقمية لعملائه، وإدارة المشتريات والنقاط والمكافآت، والتواصل مع العملاء من خلال الإشعارات والعروض.

النظام يعتمد على QR Code كوسيلة سريعة لربط العميل بالكافيه، وعلى Digital Membership Card لعرض بيانات العضوية، وعلى Geofencing لإرسال إشعارات مبنية على قرب العميل من الكافيه.

الهدف الأساسي هو تحويل العلاقة بين الكافيه والعميل من مجرد عملية شراء إلى علاقة مستمرة يمكن قياسها وتحسينها.

## Business Goals

1. زيادة معدل عودة العملاء للكافيه.
2. تحسين تجربة العملاء وتقليل الاعتماد على الكروت الورقية.
3. تمكين الكافيه من متابعة المشتريات والزيارات والمكافآت.
4. توفير قناة تسويقية مباشرة بين الكافيه وعملائه.
5. إنشاء منصة SaaS قابلة للاشتراك من عدد كبير من الكافيهات.
6. توفير بيانات تساعد صاحب الكافيه على اتخاذ قرارات تجارية أفضل.

## Product Vision

توفير نظام موحد وسهل الاستخدام يسمح لأي كافيه بإنشاء برنامج ولاء رقمي وإدارته دون الحاجة إلى تطوير تطبيق خاص به.

---

# 2. Business Analysis

## 2.1 Problem Statement

الكافيهات الصغيرة والمتوسطة تواجه مجموعة من المشكلات:

- صعوبة الاحتفاظ بالعملاء الحاليين.
- عدم وجود سجل موحد لزيارات ومشتريات العملاء.
- الاعتماد على بطاقات الولاء الورقية.
- صعوبة قياس تأثير العروض والخصومات.
- عدم وجود وسيلة تلقائية للتواصل مع العميل عند عودته.
- عدم وجود نظام بسيط لإدارة نقاط ومكافآت العملاء.

## 2.2 Proposed Solution

توفير منصة تجمع بين:

- QR-Based Membership.
- Digital Loyalty Card.
- Purchase Tracking.
- Points & Rewards.
- Customer Management.
- Campaign Management.
- Push Notifications.
- Location-Based Notifications.
- Analytics Dashboard.

## 2.3 Target Customers

### Primary Customers

أصحاب الكافيهات والمطاعم الصغيرة والمتوسطة.

### Secondary Customers

- سلاسل الكافيهات.
- محلات العصائر.
- محلات الحلويات.
- المطاعم السريعة.
- محلات القهوة المتخصصة.

## 2.4 Value Proposition

| المستخدم | القيمة المقدمة |
|---|---|
| Cafe Owner | زيادة العملاء المتكررين ومتابعة الأداء |
| Cafe Staff | تسجيل المشتريات بسرعة |
| Customer | نقاط ومكافآت وتجربة شراء أفضل |
| Platform Owner | إيرادات اشتراكات SaaS وإدارة المنصة |

---

# 3. Business Model

## 3.1 SaaS Subscription

كل كافيه يشترك في المنصة مقابل اشتراك شهري أو سنوي.

### Suggested Plans

| Plan | Features |
|---|---|
| Starter | عضوية، QR، نقاط، بطاقة رقمية |
| Growth | حملات، تقارير، إشعارات متقدمة |
| Pro | Geofencing، فروع متعددة، تحليلات متقدمة |

الأسعار يتم تحديدها بعد اختبار السوق وتكلفة التشغيل.

## 3.2 Future Revenue Streams

- Paid promotional campaigns.
- Advanced analytics.
- White-label mobile applications.
- SMS notifications.
- POS integrations.
- Custom loyalty program configurations.

## 3.3 MVP Revenue Strategy

في أول إصدار، يتم التركيز على اشتراك الكافيه في النظام.

لا يتم إدخال محفظة مالية أو معالجة مدفوعات العملاء داخل المنصة في النسخة الأولى.

---

# 4. User Roles & Permissions

## 4.1 Platform Super Admin

مسؤول المنصة بالكامل.

Permissions:
- إدارة الكافيهات.
- إدارة الاشتراكات.
- إدارة خطط الأسعار.
- تعطيل الكافيهات.
- مراجعة الاستخدام.
- إدارة الدعم الفني.
- متابعة النظام والإحصائيات العامة.

## 4.2 Cafe Owner

صاحب الكافيه.

Permissions:
- إدارة بيانات الكافيه.
- إدارة الفروع.
- إدارة الموظفين.
- إدارة العملاء.
- إدارة نقاط الولاء.
- إنشاء المكافآت.
- إنشاء الحملات.
- متابعة التقارير.
- إدارة QR Codes.

## 4.3 Cafe Manager

مدير فرع أو مدير تشغيل.

Permissions:
- إدارة عمليات الفرع.
- مراجعة المشتريات.
- إدارة الموظفين حسب الصلاحيات.
- متابعة العملاء والمكافآت.
- إدارة الحملات المسموح بها.

## 4.4 Cafe Cashier

موظف الكاشير.

Permissions:
- مسح QR العميل.
- تسجيل المشتريات.
- إضافة النقاط من خلال عملية شراء صحيحة.
- استبدال المكافآت.
- مراجعة بيانات العضوية الأساسية.

لا يمتلك صلاحية تعديل رصيد النقاط مباشرة أو حذف سجل المشتريات.

## 4.5 Customer

العميل.

Permissions:
- إنشاء حساب.
- الانضمام للكافيه.
- عرض البطاقة الرقمية.
- عرض النقاط.
- مراجعة المشتريات.
- استبدال المكافآت.
- إدارة موافقات الإشعارات والموقع.

---

# 5. Functional Requirements

## FR-01 Authentication

- تسجيل العميل باستخدام Email أو Phone.
- تسجيل دخول آمن.
- استعادة كلمة المرور.
- إدارة جلسات المستخدم.
- Refresh Tokens.
- إمكانية تسجيل الخروج من الأجهزة.

## FR-02 Cafe Management

- إنشاء كافيه.
- تعديل بيانات الكافيه.
- إضافة فروع.
- تحديد موقع الفرع.
- تحديد نطاق Geofence.
- إدارة حالة الكافيه.
- إدارة QR الخاص بالكافيه.

## FR-03 Membership

- إنشاء عضوية للعميل داخل الكافيه.
- إنشاء Membership Card.
- إنشاء Membership Number.
- إنشاء QR Token خاص بالعميل.
- إدارة حالة العضوية.
- منع إنشاء عضويات مكررة لنفس العميل داخل الكافيه.

## FR-04 Purchase Management

- تسجيل عملية شراء.
- تحديد قيمة المشتريات.
- حساب النقاط.
- تسجيل الموظف الذي نفذ العملية.
- تسجيل الفرع.
- تسجيل تاريخ العملية.
- دعم إلغاء عملية شراء بطريقة آمنة.

## FR-05 Loyalty Engine

- إعداد قواعد النقاط.
- تحديد النقاط مقابل قيمة الشراء.
- تحديد الحد الأدنى للاستبدال.
- إنشاء المكافآت.
- استبدال النقاط.
- تسجيل كل حركة نقاط.
- منع الرصيد السالب.

## FR-06 Notifications

- Push Notifications.
- Purchase Notifications.
- Reward Notifications.
- Campaign Notifications.
- Geofence Notifications.
- Notification Preferences.

## FR-07 Analytics

- إجمالي المبيعات المسجلة.
- عدد العملاء.
- عدد الأعضاء الجدد.
- عدد الزيارات.
- عدد المشتريات.
- النقاط الممنوحة.
- المكافآت المستبدلة.
- أداء الحملات.

---

# 6. Non-Functional Requirements

## Performance

- API response target: أقل من 500ms للعمليات العادية في ظروف التشغيل الطبيعية.
- دعم Pagination في جميع القوائم.
- استخدام Indexes مناسبة.
- منع تحميل كل بيانات العملاء دفعة واحدة.

## Security

- Authentication باستخدام JWT.
- Role-Based Access Control.
- Tenant Isolation.
- Rate Limiting.
- Validation لجميع المدخلات.
- Secure QR Tokens.
- Audit Logs للعمليات الحساسة.
- حماية من إعادة إرسال عمليات الشراء.
- عدم تخزين بيانات مالية حساسة غير مطلوبة.

## Scalability

تصميم النظام يسمح بالتوسع التدريجي من عدد قليل من الكافيهات إلى آلاف الكافيهات.

لا يتم افتراض قدرة محددة على عدد المستخدمين قبل إجراء Load Testing.

## Reliability

- Database Backups.
- Error Monitoring.
- Retry Mechanism للإشعارات.
- Idempotency للعمليات الحساسة.
- Transactional Database Operations.

---

# 7. System Architecture

## 7.1 High-Level Architecture

```mermaid
flowchart TB
    Customer[Customer Flutter App]
    CafeWeb[Cafe Web Dashboard]
    AdminWeb[Platform Admin Dashboard]

    API[NestJS Backend API]

    Auth[Authentication]
    CafeModule[Cafe Management]
    Membership[Membership Module]
    Purchase[Purchase Module]
    Loyalty[Loyalty Engine]
    Campaign[Campaign Module]
    Geo[Geofencing Module]
    Notify[Notification Module]

    DB[(PostgreSQL)]
    FCM[Firebase Cloud Messaging]
    OS[Android / iOS Geofencing]

    Customer --> API
    CafeWeb --> API
    AdminWeb --> API

    API --> Auth
    API --> CafeModule
    API --> Membership
    API --> Purchase
    API --> Loyalty
    API --> Campaign
    API --> Geo
    API --> Notify

    Auth --> DB
    CafeModule --> DB
    Membership --> DB
    Purchase --> DB
    Loyalty --> DB
    Campaign --> DB
    Geo --> DB
    Notify --> DB

    OS --> Customer
    Customer --> Geo
    Notify --> FCM
    FCM --> Customer
```

## 7.2 Recommended Backend Structure

```text
src/
├── common/
│   ├── decorators/
│   ├── guards/
│   ├── filters/
│   ├── interceptors/
│   └── utilities/
│
├── modules/
│   ├── auth/
│   ├── users/
│   ├── tenants/
│   ├── cafes/
│   ├── branches/
│   ├── memberships/
│   ├── qr/
│   ├── purchases/
│   ├── loyalty/
│   ├── rewards/
│   ├── campaigns/
│   ├── geofencing/
│   ├── notifications/
│   ├── analytics/
│   ├── subscriptions/
│   └── audit/
│
├── database/
├── config/
└── main.ts
```

---

# 8. Database Design

## 8.1 Database Principles

- PostgreSQL هو مصدر البيانات الأساسي.
- استخدام UUID كـ Primary Key.
- جميع الجداول الأساسية تحتوي على `created_at` و`updated_at`.
- كل بيانات الكافيه مرتبطة بـ `tenant_id`.
- استخدام Soft Delete عند الحاجة.
- تسجيل عمليات النقاط في Ledger مستقل.
- عدم تخزين رصيد النقاط فقط دون سجل للحركات.

## 8.2 Main Entities

### Users

يمثل جميع المستخدمين.

Fields:
- id
- full_name
- email
- phone
- password_hash
- status
- created_at
- updated_at

### Tenants

يمثل حساب الكافيه أو المؤسسة المشتركة.

Fields:
- id
- name
- slug
- status
- subscription_plan_id
- created_at

### Tenant Members

يربط المستخدم بالكافيه ويحدد دوره.

Fields:
- id
- tenant_id
- user_id
- role
- status

### Cafes

يمثل بيانات الكافيه.

Fields:
- id
- tenant_id
- name
- description
- logo_url
- status

### Branches

يمثل فروع الكافيه.

Fields:
- id
- cafe_id
- name
- address
- latitude
- longitude
- geofence_radius
- status

### Memberships

يمثل عضوية العميل داخل الكافيه.

Fields:
- id
- tenant_id
- cafe_id
- branch_id
- customer_id
- membership_number
- status
- joined_at

Unique Constraint:

`UNIQUE(cafe_id, customer_id)`

### QR Tokens

Fields:
- id
- tenant_id
- membership_id
- token_hash
- token_type
- expires_at
- revoked_at

يجب ألا يتم تخزين QR Token حساس كنص واضح إذا كان يمثل صلاحية تنفيذ عمليات.

### Purchases

Fields:
- id
- tenant_id
- cafe_id
- branch_id
- membership_id
- cashier_id
- amount
- currency
- points_earned
- status
- idempotency_key
- created_at

### Loyalty Accounts

Fields:
- id
- tenant_id
- membership_id
- points_balance
- lifetime_points
- updated_at

### Loyalty Transactions

Fields:
- id
- tenant_id
- loyalty_account_id
- purchase_id
- reward_redemption_id
- transaction_type
- points
- balance_after
- description
- created_at

Transaction Types:
- EARN
- REDEEM
- REFUND
- ADJUSTMENT
- EXPIRE

### Rewards

Fields:
- id
- tenant_id
- cafe_id
- name
- description
- points_required
- status
- valid_from
- valid_until

### Reward Redemptions

Fields:
- id
- tenant_id
- membership_id
- reward_id
- branch_id
- cashier_id
- points_spent
- status
- redeemed_at

### Campaigns

Fields:
- id
- tenant_id
- cafe_id
- name
- campaign_type
- title
- message
- status
- starts_at
- ends_at
- cooldown_hours

### Geofence Events

Fields:
- id
- tenant_id
- membership_id
- branch_id
- event_type
- occurred_at
- processed_at
- status

### Notification Logs

Fields:
- id
- tenant_id
- user_id
- campaign_id
- notification_type
- delivery_status
- sent_at
- error_message

### User Consents

Fields:
- id
- user_id
- tenant_id
- consent_type
- is_granted
- granted_at
- revoked_at

Consent Types:
- PUSH_NOTIFICATIONS
- LOCATION_MARKETING
- BACKGROUND_LOCATION

---

# 9. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    USERS ||--o{ TENANT_MEMBERS : belongs
    TENANTS ||--o{ TENANT_MEMBERS : has

    TENANTS ||--o{ CAFES : owns
    CAFES ||--o{ BRANCHES : contains

    USERS ||--o{ MEMBERSHIPS : customer
    CAFES ||--o{ MEMBERSHIPS : has
    MEMBERSHIPS ||--|| LOYALTY_ACCOUNTS : owns

    MEMBERSHIPS ||--o{ PURCHASES : makes
    BRANCHES ||--o{ PURCHASES : receives
    USERS ||--o{ PURCHASES : cashier

    LOYALTY_ACCOUNTS ||--o{ LOYALTY_TRANSACTIONS : ledger

    CAFES ||--o{ REWARDS : offers
    MEMBERSHIPS ||--o{ REWARD_REDEMPTIONS : redeems
    REWARDS ||--o{ REWARD_REDEMPTIONS : redeemed

    CAFES ||--o{ CAMPAIGNS : creates
    BRANCHES ||--o{ GEOFENCE_EVENTS : tracks
    MEMBERSHIPS ||--o{ GEOFENCE_EVENTS : generates

    USERS ||--o{ NOTIFICATION_LOGS : receives
    USERS ||--o{ USER_CONSENTS : controls
```

---

# 10. Loyalty Points Logic

## 10.1 Earning Points

Example rule:

كل 10 جنيه مشتريات = نقطة واحدة.

```text
Purchase Amount = 150 EGP
Points Rule = 10 EGP per Point

Earned Points = 150 / 10
Earned Points = 15
```

يتم حساب النقاط في Backend فقط.

## 10.2 Redeeming Rewards

مثال:

```text
Reward: Free Coffee
Required Points: 100

Customer Balance: 150

After Redemption:
Balance = 50
```

عملية الاستبدال يجب أن تتم داخل Database Transaction.

## 10.3 Ledger Principle

لا يتم تعديل النقاط دون تسجيل حركة.

كل عملية Earn أو Redeem أو Refund تنشئ سجلًا في `loyalty_transactions`.

رصيد النقاط يتم تحديثه داخل نفس Transaction لضمان سلامة البيانات.

---

# 11. QR System Design

## Cafe QR

QR خاص بالفرع، يحتوي على رابط عام أو معرف فرع غير حساس.

Example:

```text
https://app.example.com/join?branch=BRANCH_ID
```

وظيفته:
- فتح صفحة الكافيه.
- عرض معلومات الكافيه.
- تسجيل العميل في العضوية.
- فتح البطاقة الرقمية.

## Customer QR

QR خاص بعضوية العميل.

يفضل استخدام Token عشوائي محدود الصلاحية أو Token قابل للإلغاء.

لا يتم استخدام User ID وحده كوسيلة مصادقة.

## QR Security

- عدم السماح بتسجيل المشتريات من QR العام.
- الكاشير يحتاج Authentication.
- كل Purchase يحتاج Idempotency Key.
- منع تكرار نفس العملية.
- تسجيل الموظف والفرع.
- إلغاء QR Token عند الاشتباه في إساءة الاستخدام.

---

# 12. Geofencing Business Logic

## Geofence Registration

بعد انضمام العميل للكافيه:

1. التطبيق يحصل على بيانات الفرع.
2. يتحقق من موافقة العميل على استخدام الموقع.
3. يسجل Geofence محليًا على الجهاز.
4. يراقب النظام أحداث Enter وExit وDwell.

## Event Processing

```mermaid
sequenceDiagram
    participant App as Flutter App
    participant OS as Native Geofence
    participant API as NestJS
    participant DB as PostgreSQL
    participant FCM as Firebase

    App->>API: Register Cafe
    API-->>App: Branch Location + Radius
    App->>OS: Register Geofence

    OS->>App: Enter Event
    App->>API: Geofence Event

    API->>DB: Validate Membership
    API->>DB: Check Consent & Cooldown
    API->>DB: Save Event

    API->>FCM: Send Notification
    FCM-->>App: Push Notification
```

## Geofence Rules

- Default radius: 150–250 meters.
- Use Dwell to avoid notifications for passersby.
- Notification cooldown: configurable.
- One notification per campaign per cooldown period.
- Customer can disable location marketing.
- Backend validates every event.
- No continuous GPS tracking.

## Important Limitation

Geofencing is not guaranteed to trigger instantly. OS restrictions, battery optimization, permissions, and device settings may delay or prevent an event.

The QR scan remains the reliable primary interaction.

---

# 13. API Design

Base URL:

```text
/api/v1
```

## Authentication

```http
POST /auth/register
POST /auth/login
POST /auth/refresh
POST /auth/logout
```

## Cafes

```http
POST /cafes
GET /cafes
GET /cafes/:cafeId
PATCH /cafes/:cafeId
```

## Branches

```http
POST /cafes/:cafeId/branches
GET /cafes/:cafeId/branches
PATCH /branches/:branchId
```

## Membership

```http
POST /memberships/join
GET /memberships/me
GET /memberships/:membershipId
```

## QR

```http
POST /qr/resolve
POST /qr/rotate
POST /qr/revoke
```

## Purchases

```http
POST /purchases
GET /purchases
GET /purchases/:purchaseId
POST /purchases/:purchaseId/refund
```

## Loyalty

```http
GET /loyalty/accounts/me
GET /loyalty/transactions
POST /loyalty/redeem
```

## Rewards

```http
POST /rewards
GET /rewards
PATCH /rewards/:rewardId
```

## Campaigns

```http
POST /campaigns
GET /campaigns
PATCH /campaigns/:campaignId
POST /campaigns/:campaignId/activate
```

## Geofencing

```http
POST /geofences/events
GET /geofences/branches
```

## Notifications

```http
POST /notifications/register-device
GET /notifications
PATCH /notifications/preferences
```

---

# 14. Website Visual Engineering

## 14.1 Design Direction

The website يجب أن يعكس:

- Premium Coffee Experience.
- Modern SaaS Platform.
- Clean and Minimal Interface.
- High Readability.
- Strong Visual Hierarchy.
- Simple Navigation.
- Fast Operational Workflows.

التصميم لا يكون مجرد Dashboard تقليدي مليان Cards؛ لازم يكون واضح وسريع ومناسب للاستخدام اليومي داخل الكافيه.

## 14.2 Visual Identity

### Brand Personality

- Premium.
- Friendly.
- Trustworthy.
- Modern.
- Simple.

### Color Palette

| Token | Color | Usage |
|---|---|---|
| Primary | #3B2A22 | Main brand |
| Primary Light | #6B4F3B | Secondary brand |
| Accent | #D9A86C | Rewards and highlights |
| Background | #F7F5F1 | Main page background |
| Surface | #FFFFFF | Cards and panels |
| Text Primary | #29231F | Main text |
| Text Secondary | #756D66 | Secondary text |
| Success | #2F855A | Success states |
| Warning | #D69E2E | Warning states |
| Error | #C53030 | Error states |

### Dark Mode

```text
Background: #171411
Surface: #211C18
Primary: #D9A86C
Text: #F5F0E8
Secondary Text: #B8ACA0
```

## 14.3 Typography

Recommended Font:

- Arabic: Cairo or IBM Plex Sans Arabic.
- English: Inter.

Typography Scale:

| Style | Size |
|---|---:|
| Display | 32–40px |
| H1 | 28px |
| H2 | 24px |
| H3 | 20px |
| Body | 14–16px |
| Caption | 12px |

Use font weights:
- 400 Regular.
- 500 Medium.
- 600 SemiBold.
- 700 Bold.

## 14.4 Spacing System

Use an 8-point spacing system:

```text
4px
8px
16px
24px
32px
40px
48px
64px
```

Avoid arbitrary spacing values unless needed for precise visual alignment.

## 14.5 Border Radius

```text
Small: 8px
Medium: 12px
Large: 16px
Card: 20px
Modal: 24px
```

## 14.6 Shadows

Use subtle shadows only for elevated surfaces.

Avoid heavy shadows, excessive gradients, and too many colored containers.

---

# 15. Website Information Architecture

## Public Website

```text
/
├── Home
├── Features
├── Pricing
├── About
├── Contact
├── Login
└── Register
```

## Cafe Dashboard

```text
/dashboard
├── Overview
├── Customers
├── Membership Cards
├── Purchases
├── Loyalty & Rewards
├── Campaigns
├── Notifications
├── QR Management
├── Geofencing
├── Branches
├── Staff
├── Analytics
├── Subscription
└── Settings
```

## Platform Admin

```text
/admin
├── Overview
├── Tenants
├── Cafes
├── Subscriptions
├── Plans
├── Usage
├── Notifications
├── Support
├── Audit Logs
└── System Settings
```

---

# 16. Dashboard Layout Engineering

## Desktop Layout

```text
┌────────────────────────────────────────────────────────────┐
│ Topbar: Search | Notifications | Profile                  │
├───────────────┬────────────────────────────────────────────┤
│               │                                            │
│ Sidebar       │ Page Header                               │
│               │                                            │
│ Overview      │ KPI Cards                                 │
│ Customers     │                                            │
│ Purchases     │ Charts                                    │
│ Rewards       │                                            │
│ Campaigns     │ Recent Activity                            │
│ Settings      │                                            │
│               │                                            │
└───────────────┴────────────────────────────────────────────┘
```

## Sidebar

- Fixed width: 240–260px.
- Collapsible to icon-only mode.
- Active item uses subtle background and accent.
- Group navigation by business function.
- Show current cafe/branch selector.

## Topbar

Contains:
- Global search.
- Current branch.
- Notification center.
- User profile.
- Theme toggle.

## Main Content

- Maximum content width: 1440px.
- Page padding: 24–32px.
- Section gap: 24px.
- Responsive grid.
- Clear page title and primary action.

---

# 17. Dashboard Pages

## 17.1 Overview

KPI Cards:

- Total Customers.
- Active Members.
- Purchases Today.
- Loyalty Points Issued.
- Reward Redemptions.
- Returning Customers.

Charts:
- Purchases over time.
- Customer growth.
- Reward redemption rate.
- Campaign performance.

Recent Activity:
- New membership.
- Purchase recorded.
- Reward redeemed.
- Campaign activated.

## 17.2 Customers

Features:
- Search by name or phone.
- Filter by membership status.
- Filter by branch.
- Filter by last visit.
- Customer details drawer.
- Membership card preview.
- Purchase history.
- Loyalty transaction history.

## 17.3 Purchases

Features:
- Purchase table.
- Purchase details.
- Branch filter.
- Cashier filter.
- Date range.
- Purchase status.
- Refund action with confirmation.

## 17.4 Loyalty & Rewards

Features:
- Points rules.
- Reward catalog.
- Reward creation.
- Points expiration settings.
- Redemption history.
- Reward availability.

## 17.5 Campaigns

Features:
- Campaign list.
- Campaign creation wizard.
- Target audience.
- Campaign schedule.
- Notification preview.
- Campaign performance.

## 17.6 Geofencing

Features:
- Branch map.
- Geofence radius.
- Campaign selection.
- Dwell duration.
- Cooldown period.
- Location consent metrics.
- Notification performance.

## 17.7 QR Management

Features:
- Cafe QR.
- Branch QR.
- Customer QR configuration.
- QR download.
- QR print layout.
- Token rotation and revocation.

---

# 18. UX Engineering

## User Experience Principles

1. The customer should join a cafe in a few steps.
2. QR scanning should open the correct cafe automatically.
3. Membership card should be accessible from the home screen.
4. Cashier purchase registration should take minimal time.
5. Points should update immediately after successful purchase.
6. Errors should be clear and actionable.
7. No important action should depend only on color.
8. All forms should have validation and loading states.

## Cashier Flow

```mermaid
flowchart TD
    A[Open Cashier Screen]
    B[Scan Customer QR]
    C[Load Membership]
    D[Enter Purchase Amount]
    E[Calculate Points]
    F[Confirm Purchase]
    G[Save Purchase]
    H[Update Loyalty Balance]
    I[Show Success]

    A --> B --> C --> D --> E --> F --> G --> H --> I
```

## Customer Flow

```mermaid
flowchart TD
    A[Scan Cafe QR]
    B[Open Cafe Page]
    C{Authenticated?}
    D[Login or Register]
    E[Join Cafe]
    F[Create Membership]
    G[Show Digital Card]
    H[View Points and Rewards]

    A --> B --> C
    C -->|No| D --> E
    C -->|Yes| E
    E --> F --> G --> H
```

---

# 19. Responsive Design

## Breakpoints

```text
Mobile: 320–767px
Tablet: 768–1023px
Desktop: 1024–1439px
Large Desktop: 1440px+
```

## Mobile

- Sidebar becomes drawer.
- KPI cards use 2-column grid.
- Tables become cards or horizontal scroll.
- Forms use full width.
- Primary action remains visible.
- Avoid tiny controls.

## Tablet

- Collapsible sidebar.
- 2-column content grid.
- Charts adapt to available width.

## Desktop

- Full sidebar.
- 4-column KPI layout where appropriate.
- Tables and charts side by side.
- Max-width content container.

## Accessibility

- Minimum touch target: 44×44px.
- WCAG AA contrast target.
- Keyboard navigation.
- Focus indicators.
- Screen reader labels.
- RTL and LTR support.

---

# 20. Design System Components

Reusable components should include:

```text
AppShell
Sidebar
Topbar
PageHeader
StatCard
DataTable
SearchField
FilterBar
DateRangePicker
StatusBadge
EmptyState
ErrorState
LoadingSkeleton
ConfirmDialog
FormField
SelectField
Toast
Drawer
Modal
Pagination
```

## Component States

Every interactive component should support:

- Default.
- Hover.
- Focus.
- Active.
- Disabled.
- Loading.
- Error.
- Success.

## Buttons

Primary:
- Main action.

Secondary:
- Supporting action.

Ghost:
- Low emphasis.

Danger:
- Destructive action.

All destructive actions require confirmation.

---

# 21. Frontend Engineering Rules

- Use feature-based folder structure.
- Separate UI, state, API, and models.
- Avoid large monolithic pages.
- Reuse design system components.
- Use typed API responses.
- Handle loading, empty, error, and success states.
- Use server-side pagination for large tables.
- Avoid unnecessary re-rendering.
- Do not expose secrets in frontend code.
- Keep authorization enforcement in Backend.

Suggested Web Structure:

```text
src/
├── app/
├── features/
│   ├── dashboard/
│   ├── customers/
│   ├── purchases/
│   ├── loyalty/
│   ├── campaigns/
│   ├── geofencing/
│   └── settings/
├── components/
│   ├── ui/
│   ├── layout/
│   └── data-display/
├── services/
├── hooks/
├── types/
└── styles/
```

---

# 22. Testing Strategy

## Backend Tests

- Authentication.
- Tenant isolation.
- Role permissions.
- Membership creation.
- Purchase calculation.
- Loyalty transactions.
- Reward redemption.
- QR validation.
- Campaign eligibility.
- Geofence cooldown.
- Notification delivery status.

## Flutter Tests

- QR scanning.
- Membership card.
- Purchase history.
- Loyalty balance.
- Permission flows.
- Notification handling.
- Geofence registration.
- Background event handling.

## Web Tests

- Navigation.
- Responsive layout.
- Form validation.
- Customer management.
- Purchase management.
- Campaign creation.
- Permission-based UI.
- RTL/LTR layout.

## Security Tests

- Cross-tenant data access.
- Invalid QR tokens.
- Replay attacks.
- Duplicate purchase requests.
- Unauthorized refunds.
- Loyalty balance manipulation.
- Unauthorized campaign activation.

---

# 23. MVP Acceptance Criteria

The MVP is considered ready when:

1. Cafe owner can create and configure a cafe.
2. Cafe can generate a public QR.
3. Customer can scan QR and join.
4. Customer receives a digital membership card.
5. Cashier can scan customer QR.
6. Cashier can register a purchase.
7. Points are calculated by Backend.
8. Customer sees updated balance.
9. Customer can redeem an eligible reward.
10. Cafe owner can review customer activity.
11. Push notifications are delivered successfully.
12. Tenant data is isolated.
13. Core workflows pass automated tests.

Geofencing is not required for MVP launch; it is a Phase 2 feature.

---

# 24. Implementation Roadmap

## Phase 1 — Foundation

- Project setup.
- Database schema.
- Authentication.
- Tenant management.
- Cafe and branch management.
- Authorization.

## Phase 2 — Membership

- QR generation.
- QR scanning.
- Membership creation.
- Digital card.
- Customer profile.

## Phase 3 — Loyalty

- Purchases.
- Points ledger.
- Rewards.
- Redemption.
- Refund handling.

## Phase 4 — Dashboard

- Cafe overview.
- Customers.
- Purchases.
- Rewards.
- QR management.

## Phase 5 — Notifications

- Firebase setup.
- Device registration.
- Notification preferences.
- Purchase and reward notifications.

## Phase 6 — Geofencing

- Native Geofence registration.
- Background event handling.
- Campaign eligibility.
- Cooldown.
- Push notifications.

## Phase 7 — SaaS Operations

- Subscription plans.
- Usage limits.
- Billing integration.
- Platform admin.
- Monitoring and backups.

---

# 25. Final Architecture Decision

The recommended architecture for the first production version is:

```text
Flutter Customer App
        |
        v
NestJS REST API
        |
        v
PostgreSQL + Prisma
        |
        v
Firebase Cloud Messaging
```

Cafe Dashboard:

```text
Next.js Web Dashboard
        |
        v
NestJS REST API
```

Geofencing:

```text
Native Android / iOS Geofencing
        |
        v
Flutter Event Handler
        |
        v
NestJS Validation
        |
        v
Firebase Push Notification
```

## Final Product Principle

ابدأ ببناء نظام ولاء حقيقي يعمل بالكامل من خلال QR والمشتريات والنقاط.

بعد التأكد من أن الكافيهات والعملاء يستخدمون النظام، أضف Geofencing كميزة تسويقية متقدمة.

بهذا الشكل، المشروع يحقق قيمة تجارية من أول إصدار، مع الحفاظ على Architecture تسمح بالتوسع إلى منصة SaaS متكاملة.
