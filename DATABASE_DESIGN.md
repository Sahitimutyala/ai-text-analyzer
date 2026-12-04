# Database Design: AI Text Analyzer

A step-by-step guide to designing a database for this app, using the app's real code as the example.

> **Status.** The **PostgreSQL database now exists** on Supabase. Its tables are created from [`db/schema.sql`](db/schema.sql) with `npm run db:setup` (see [section 10](#10-the-design-in-postgresql-proposed)). **The app doesn't use it yet:** history is still saved in the browser's localStorage, and there are **no user accounts or sign-in**. Everything marked **[Proposed]** is a plan for a future stage. Everything marked **[Exists today]** describes the code as it is now.

**How to read this document.** Each section starts with a **"Think first"** question. Try to answer it yourself before reading on. Then read the explanation, which uses examples from this app. Every section ends with a one-line **Takeaway**. There are 10 check-your-understanding questions at the end.

**Contents**

- [0. What the app saves today](#0-what-the-app-saves-today-exists-today)
- [1. What is a data model?](#1-what-is-a-data-model)
- [2. What should an Analysis record contain?](#2-what-should-an-analysis-record-contain)
- [3. Why does each record need a unique ID?](#3-why-does-each-record-need-a-unique-id)
- [4. What is a User ID, and why might we need it?](#4-what-is-a-user-id-and-why-might-we-need-it)
- [5. How can one user have many analyses?](#5-how-can-one-user-have-many-analyses)
- [6. How do we search, filter and sort records?](#6-how-do-we-search-filter-and-sort-records)
- [7. What happens when a user deletes an analysis?](#7-what-happens-when-a-user-deletes-an-analysis)
- [8. Collections and documents vs tables and rows](#8-collections-and-documents-vs-tables-and-rows)
- [9. The design in MongoDB](#9-the-design-in-mongodb-proposed)
- [10. The design in PostgreSQL](#10-the-design-in-postgresql-proposed)
- [11. Migration plan: from localStorage to a database](#11-migration-plan-from-localstorage-to-a-database-proposed)
- [12. Decisions and open questions](#12-decisions-and-open-questions)
- [13. Check your understanding](#13-check-your-understanding)

---

## 0. What the app saves today [Exists today]

Before designing anything new, look at what the app already stores. The design should start from real data, not guesses.

**Where:** the browser's localStorage, under one key, `ai-text-analyzer:history`.
**Which code:** `lib/history.ts`. Search, filter and sort are in `lib/historyFilters.ts`.
**How much:** at most 5 analyses (`MAX_HISTORY = 5`), newest first.

The shape is defined by two TypeScript types:

```ts
// lib/types.ts
export type Sentiment = "Positive" | "Negative" | "Neutral";

export interface AnalysisResult {
  summary: string;           // 1–3 sentences
  sentiment: Sentiment;      // exactly one of the three values
  topics: string[];          // 3–5 short topic labels
  suggestedResponse: string; // a reply someone could send back
}

// lib/history.ts
export interface HistoryItem {
  id: string;             // e.g. "1764151500000-k3j9x2"
  text: string;           // the original input text
  result: AnalysisResult; // what the AI returned
  analyzedAt: string;     // e.g. "2026-11-26T14:05:00.000Z"
}
```

One real saved item looks like this:

```json
{
  "id": "1764151500000-k3j9x2",
  "text": "My package arrived two weeks late and the screen was cracked. I want a refund.",
  "result": {
    "summary": "The customer received a late, damaged package and wants a refund.",
    "sentiment": "Negative",
    "topics": ["Late Delivery", "Damaged Product", "Refund Request"],
    "suggestedResponse": "I'm very sorry your order arrived late and damaged…"
  },
  "analyzedAt": "2026-11-26T14:05:00.000Z"
}
```

These are the history operations that exist today, and the functions behind them:

| Operation | Function | File | What it really does |
|---|---|---|---|
| Save a new analysis | `addToHistory(text, result)` | `lib/history.ts` | Adds it first, removes an older item with the same text, keeps 5, then `localStorage.setItem` |
| Read the history | `useHistory()` | `lib/history.ts` | `localStorage.getItem`, then `JSON.parse` |
| Search, filter, sort | `filterAndSortHistory(items, view)` | `lib/historyFilters.ts` | Works on a copy in the browser. Never changes storage. |
| Delete one | `deleteFromHistory(id)` | `lib/history.ts` | Saves the list without that `id` |
| Clear all | `clearHistory()` | `lib/history.ts` | `localStorage.removeItem` |

**Limits of today's approach:**

| Today (localStorage) | Problem |
|---|---|
| Saved in one browser on one device | You can't see your history on your phone |
| Lost when browser data is cleared | No backup |
| Doesn't know who the user is | Everyone using the same browser shares one history |
| Only 5 items (localStorage is small, about 5 MB) | Older analyses are thrown away |
| Search runs in the browser over 5 items | Fine for 5 items, too slow for thousands |

> **Takeaway:** we already have a clear, tested data shape (`HistoryItem`). The database design starts from it. We are not inventing data from nothing.

---

## 1. What is a data model?

> **Think first:** if you had to describe the app's saved data to someone without showing them any code, what would you say?

A **data model** is a plan for your data. It answers four questions:

1. **What things** do we store? These are called *entities*. Here: **Users** and **Analyses**.
2. **What facts** do we store about each thing? These are *fields* or *attributes*. For example, an Analysis has `text`, `sentiment`, `createdAt`…
3. **What type** is each fact? Text, number, date, or a list. For example, `sentiment` is text with only 3 allowed values.
4. **How are the things connected?** These are *relationships*. For example, one User has many Analyses.

**An everyday example.** A school's data model might say: "A *Student* has a name and a date of birth. A *Class* has a subject. One student is in many classes." That plan exists before anyone builds a spreadsheet or a database.

**In this app, we already have a small data model.** It's just written in TypeScript instead of a database:

- `HistoryItem` is the **entity**.
- `text`, `result` and `analyzedAt` are its **fields**.
- `string`, `Sentiment` and `string[]` are their **types**.

What's missing today is the **User** entity and the **relationship** between users and analyses.

**Why plan before building?** Changing a data model after real users have saved data is hard. You have to move or convert all the old data. A few minutes of thinking now saves a painful change later.

> **Takeaway:** a data model is a plan of *what we store, what each piece looks like, and how the pieces connect*. It comes before choosing MongoDB or PostgreSQL.

---

## 2. What should an Analysis record contain?

> **Think first:** when you click an old analysis in Recent Analyses today, the app shows it **without calling OpenAI**. What information must be saved to make that possible?

**The rule:** an Analysis record must hold **everything needed to show it again without calling the AI**. That means:

- the original text,
- all four AI results,
- when it happened.

With a database, add **who it belongs to**.

### Proposed Analysis fields [Proposed]

| Field | Data type | Example | Purpose | Why I recommend it | Today? |
|---|---|---|---|---|---|
| `id` | Unique ID, made by the database | `6745f1d9…` / `9f1c2b…` | Identifies this one record | Delete and open need to point at exactly one record (see [section 3](#3-why-does-each-record-need-a-unique-id)) | Exists as `id`, but made by the browser |
| `userId` | ID, pointing to a User | `6745f0c2…` | Says who owns the analysis | Without it, everyone would see everyone's history (see [section 4](#4-what-is-a-user-id-and-why-might-we-need-it)) | **New** |
| `text` | Text, 1–5,000 characters | "My package arrived two weeks late…" | The original input | Shown in the list, put back in the text box when opened, and searched | Exists |
| `summary` | Text | "The customer received a late…" | AI summary | Shown in the Summary card, and searched | Exists (inside `result`) |
| `sentiment` | Text, one of `Positive` / `Negative` / `Neutral` | `"Negative"` | AI sentiment | Shown as a badge, and used by the sentiment filter | Exists (inside `result`) |
| `topics` | List of text, at most 5 | `["Late Delivery", "Refund Request"]` | AI topics | Shown as pills | Exists (inside `result`) |
| `suggestedResponse` | Text | "I'm very sorry your order…" | AI reply | Shown in the Suggested Response card | Exists (inside `result`) |
| `model` | Text | `"gpt-5.5"`, or `"mock"` | Which AI produced it | If we change models later, we can tell old results from new ones. The app already has this value in `OPENAI_MODEL`. | **New** |
| `createdAt` | Date and time (UTC) | `2026-11-26T14:05:00Z` | When it was analyzed | Sorting (newest or oldest) and the date shown in the list | Exists as `analyzedAt` |

### Fields I deliberately left out

| Field | Why not (for now) |
|---|---|
| `updatedAt` | An analysis never changes after it's created. You can only delete it. |
| Token count or cost | Useful for billing reports later, but the app doesn't use it today |
| IP address, browser, location | Personal data we don't need. A good rule is *don't collect data you don't use*. |
| The error message of failed analyses | The app only saves successes today, and an error isn't a result |
| Search text, selected filter, sort order | These are screen settings (in `RecentAnalyses.tsx`), not data |

### Two small rules

- **`createdAt` should be set by the server, not the browser.** A user's computer clock can be wrong, and a browser could send any date it likes.
- **Data types protect us.** Making `sentiment` accept only three values means a bug can never save `"Happy"`. The app already does this with the `Sentiment` type and the Zod schema in `lib/analyzer.ts`. The database should enforce the same rule.

> **Takeaway:** an Analysis record holds the input, the four AI results, when it happened, which model made it, and who owns it. Every field has a job in the app. If no feature uses a field, we don't store it.

---

## 3. Why does each record need a unique ID?

> **Think first:** a user analyzes "Thanks for the quick delivery!" twice. Then they click × on one of them. How does the app know *which one* to delete?

A **unique ID** is a value that belongs to exactly one record and never to any other, like a passport number.

**Why other fields can't do this job:**

| Candidate | Why it fails |
|---|---|
| `text` | The same text can be analyzed twice, or by two different users |
| `createdAt` | Two analyses can happen in the same millisecond |
| Position in the list ("the 2nd item") | Positions change after every add, delete, search or sort |
| `text` + `createdAt` together | Still not guaranteed, and long and clumsy to send around |

**The app already relies on IDs today:**

- `deleteFromHistory(id)` removes the item where `h.id === id`.
- `selectedId` in `page.tsx` remembers which item to highlight.
- React's `key={item.id}` in `RecentAnalyses.tsx` lets React track each list row.

**Today's ID vs a database ID:**

- **[Exists today]** `makeId()` builds `` `${Date.now()}-${random 6 chars}` ``. That's fine for 5 items in one browser.
- **[Proposed]** With a shared database holding millions of records from many users, let the **database** create the ID:
  - MongoDB makes an `ObjectId`.
  - PostgreSQL can make a `uuid`.

  Both are designed never to repeat.

**A good ID has no meaning.** It doesn't contain the text, the user's name, or anything that might change. If it did, editing that information would break every link to the record.

> **Takeaway:** the unique ID is how the app points at exactly one record, to open it, highlight it or delete it. Let the database create it.

---

## 4. What is a User ID, and why might we need it?

> **Think first:** imagine the app is online and two people use it: Asha on her laptop and Ben on his phone. Today, whose history does each of them see? With a database, how would the server know which analyses are Asha's?

**Today [Exists today]:** there is **no** User ID. The app doesn't need one, because localStorage already belongs to one browser. Asha's laptop holds Asha's history, and Ben's phone holds Ben's. The browser itself separates them.

**With a database [Proposed]:** all analyses from all people go into **one shared place** on the server. The server now needs a label on each record that says whose it is. That label is the **User ID**.

A **User ID** is a unique ID for a person, just like the analysis ID is for an analysis. Each analysis stores its owner's User ID in a field called `userId`.

**Why we need it:**

1. **Privacy:** Asha sees only Asha's analyses.
2. **Across devices:** Asha signs in on her phone and sees the same history as on her laptop, because both point to the same User ID.
3. **Safe delete:** Asha can delete *her* analyses, but not Ben's.

**Where the User ID comes from, and why that matters.** The User ID must come from **sign-in (authentication)**, read on the server from the user's session. It must **never** come from something the browser sends, like `?userId=123`. If it did, anyone could change the number and read someone else's history.

**Authentication doesn't exist yet.** That's why this design treats `users` and `userId` as **[Proposed]**. Until there's sign-in, the server has no trustworthy way to know who is asking. So the database step and the sign-in step should arrive together (see [section 11](#11-migration-plan-from-localstorage-to-a-database-proposed)).

The proposed User record is small. The sign-in service would own passwords and login methods, not us:

| Field | Data type | Purpose | Why I recommend it |
|---|---|---|---|
| `id` | Unique ID | Identifies the user | Every analysis points to it |
| `email` | Text, unique | Sign-in and contact | Two accounts can't share one email |
| `name` | Text, optional | Display name | Nice to have, not required |
| `createdAt` | Date and time | When the account was created | Basic record keeping |

> **Takeaway:** a User ID is the label that says *whose* analysis this is. localStorage doesn't need one, but a shared database does. It must come from sign-in on the server, never from the browser.

---

## 5. How can one user have many analyses?

> **Think first:** should we store a user's analyses *inside* the user's record, as a list, or should each analysis point back to its user?

This is called a **one-to-many relationship**: **one** user has **many** analyses, and each analysis belongs to exactly **one** user. A new user has zero analyses. An active user might have hundreds.

### Database structure diagram [Proposed]

```mermaid
erDiagram
    USERS ||--o{ ANALYSES : "owns"
    USERS {
        id id PK "unique, made by the database"
        string email "unique"
        string name "optional"
        datetime createdAt
    }
    ANALYSES {
        id id PK "unique, made by the database"
        id userId FK "points to USERS.id"
        string text "1 to 5000 characters"
        string summary
        string sentiment "Positive, Negative or Neutral"
        string_list topics "up to 5"
        string suggestedResponse
        string model "for example gpt-5.5"
        datetime createdAt "set by the server"
    }
```

How to read it:

- `PK` (primary key) is the record's own unique ID.
- `FK` (foreign key) is a field that points to another record's ID.
- `||--o{` means "**exactly one** user owns **zero or more** analyses".

The same idea as a simple picture:

```text
USER  Asha (id: u1)
  ├── ANALYSIS a1   userId: u1   "Thanks for the quick delivery!"   Positive
  ├── ANALYSIS a2   userId: u1   "The app keeps crashing on login." Negative
  └── ANALYSIS a3   userId: u1   "Meeting moved to Thursday."       Neutral

USER  Ben (id: u2)
  └── ANALYSIS a4   userId: u2   "Love the new design!"             Positive
```

### Why each analysis points to the user, not the other way round

| Option | Problem |
|---|---|
| Put a list of analyses **inside** the user record | The list grows forever, so the user record gets bigger and slower. MongoDB has a 16 MB limit per document. Deleting one analysis means rewriting the whole user record. |
| Put `userId` **on each analysis** (recommended) | Each analysis is small and independent. It's easy to add, delete or search one, and the user record never grows. |

### How to get only one user's analyses

Ask the database for analyses **where `userId` equals the signed-in user's ID**:

```text
"Give me analyses WHERE userId = u1, newest first"   →   a3, a2, a1   (never a4)
```

To make this fast with many records, add an **index** on `(userId, createdAt)`. An index works like the index at the back of a book. Instead of reading every page (every record), the database jumps straight to Asha's analyses, already sorted by date.

> **Takeaway:** one-to-many means each analysis stores its owner's `userId`. To get a user's history, filter by that `userId`.

---

## 6. How do we search, filter and sort records?

> **Think first:** today, search, filter and sort run in the browser over 5 items. What happens if a user has 3,000 analyses? Would you send all 3,000 to the browser every time?

### Today [Exists today]

`filterAndSortHistory()` in `lib/historyFilters.ts` does all three in the browser:

```ts
// 1. Search:    text or summary contains the query (ignoring case)
// 2. Filter:    sentiment is "All", or equals the chosen one
// 3. Sort:      by analyzedAt, newest or oldest first
```

This is perfect for 5 items: it's instant and needs no network.

### With a database [Proposed]

With thousands of records, sending everything to the browser would be slow and wasteful. Instead:

1. The browser sends the **user's choices** to the server, for example `?q=refund&sentiment=Negative&sort=newest`.
2. The **database** does the searching, filtering and sorting.
3. The server sends back **just one page** of matching results, for example 20.

**The three operations are the same as today, only moved:**

| Operation | Today, in `filterAndSortHistory()` | In the database |
|---|---|---|
| **Search** | `text.toLowerCase().includes(query)` | "text **or** summary contains 'refund', ignoring case" |
| **Filter** | `item.result.sentiment === "Negative"` | "sentiment **equals** 'Negative'" |
| **Sort** | `.sort()` by `Date.parse(analyzedAt)` | "**order by** createdAt, newest first" |
| **Combine** | `matchesQuery && matchesSentiment` | All conditions in **one** query, joined with AND |
| **Only my data** | Not needed, the browser is already "mine" | **Always** add "userId = me" |
| **How many** | All (at most 5) | One page at a time, with a "Load more" button |

**Example: "my Negative analyses that mention 'refund', newest first"**

```text
WHERE   userId = me
AND     sentiment = 'Negative'
AND     (text contains 'refund' OR summary contains 'refund')
ORDER BY createdAt newest first
LIMIT   20
```

You'll see this same query written for MongoDB in [section 9](#9-the-design-in-mongodb-proposed) and for PostgreSQL in [section 10](#10-the-design-in-postgresql-proposed).

**Two safety rules:**

- **Never paste the user's search text directly into a query.** Pass it as a *parameter*. Otherwise someone could type special characters that change the meaning of the query. This attack is called **injection**.
- **Always include `userId = me`**, with `me` taken from the server's sign-in session.

> **Takeaway:** search, filter and sort are the same three ideas as `filterAndSortHistory()`. With a database, they run on the server, for one user, one page at a time.

---

## 7. What happens when a user deletes an analysis?

> **Think first:** Asha clicks × on analysis `a2`. What must the server check before deleting it? And should the record disappear forever, or be recoverable?

### Today [Exists today]

`handleDeleteHistory(id)` in `page.tsx` calls `deleteFromHistory(id)` in `history.ts`. That function builds a new list without that `id` and saves it with `localStorage.setItem`. The item is gone from this browser. There is no undo.

### With a database [Proposed]

1. The browser sends `DELETE /api/analyses/a2`.
2. The server gets Asha's User ID from her sign-in session.
3. The server asks the database: "delete the analysis where `id = a2` **and** `userId = Asha`".
4. If one record was deleted, it replies success. If nothing matched, the record doesn't exist or isn't Asha's, so it replies "not found".
5. The browser removes it from the list.

**Why step 3 checks both `id` and `userId`:** if the server only checked `id`, Ben could send `DELETE /api/analyses/a2` and delete Asha's analysis just by guessing its ID. Checking both means you can only delete **your own** records.

**Clear history** is the same idea for every record: "delete all analyses where `userId = Asha`". Ben's analyses are untouched.

### Hard delete vs soft delete

| | **Hard delete** (recommended) | **Soft delete** |
|---|---|---|
| What happens | The record is removed from the database | The record stays, with `deletedAt` set to the deletion time. Every query must then skip records that have a `deletedAt`. |
| Undo | Not possible | Possible, for example within 30 days |
| Matches what users expect from "Delete"? | Yes | Not really, because the data still exists |
| Complexity | Simple | Every query needs an extra condition |

I recommend a **hard delete**. It matches today's behaviour, and when someone deletes text they wrote, they expect it to be gone.

**When a whole account is deleted [Proposed],** all of that user's analyses should be deleted too. PostgreSQL can do this automatically with `ON DELETE CASCADE`. In MongoDB, the server deletes them itself with `deleteMany({ userId })`.

> **Takeaway:** delete by `id` **and** `userId`, so users can only delete their own data. A hard delete matches what "Delete" means today.

---

## 8. Collections and documents vs tables and rows

> **Think first:** our `HistoryItem` has a nested `result` object and a `topics` list. Does that look more like a JSON object, or a spreadsheet row?

There are two main families of databases:

- **Document databases**, like **MongoDB** and **Firebase Firestore**, store records as **JSON-like documents** grouped in **collections**.
- **Relational (SQL) databases**, like **PostgreSQL** (which **Supabase** runs on), store records as **rows** in **tables** with fixed **columns**.

| | MongoDB (documents) | PostgreSQL (tables) |
|---|---|---|
| A group of records | **Collection**: `analyses` | **Table**: `analyses` |
| One record | **Document**: a JSON-like object | **Row**: one value in each column |
| A field | Field: `sentiment` | Column: `sentiment` |
| Structure | **Flexible.** Documents in one collection *can* have different fields, so our code must check the shape. | **Fixed.** Columns and their types are declared first, and the database rejects rows that don't fit. |
| Nested data like `result` and `topics` | Natural: nest objects and lists inside the document | Usually flattened into separate columns. Lists use an array column or a separate table. |
| Linking to another record | Store the other record's ID (a "reference") | **Foreign key**, combined with `JOIN` when reading |
| Adding a new field later | Just start saving it. Old documents don't have it. | Run a **migration** (`ALTER TABLE … ADD COLUMN`) |
| Language | Query objects: `find({ sentiment: "Negative" })` | SQL: `SELECT … WHERE sentiment = 'Negative'` |

**An everyday comparison.**

- A **table** is like a spreadsheet: every row has the same columns, and each cell holds one value.
- A **collection** is like a folder of filled-in forms: each form is a full JSON object, and forms can contain lists and sub-sections.

**Which fits this app?** Both fit well:

- Our `HistoryItem` is already a JSON object, which feels natural in MongoDB.
- Every analysis has exactly the same fields, and users-to-analyses is a simple, clear relationship. That also feels natural in PostgreSQL.

So the choice can depend on other things: built-in sign-in (Supabase and Firebase have it), hosting, cost, and what the team wants to learn.

> **Takeaway:** collection ≈ table, document ≈ row, field ≈ column. Documents are flexible and nested. Tables are fixed and flat, and the database enforces their rules.

---

## 9. The design in MongoDB [Proposed]

> **Think first:** which parts of today's `HistoryItem` could stay exactly as they are in a MongoDB document?

Almost all of it. MongoDB documents are JSON-like, so a document looks very close to today's `HistoryItem`. We add `userId` and `model`, rename `analyzedAt` to `createdAt`, and let MongoDB make `_id`.

### Example documents

```js
// Collection: users
{
  _id: ObjectId("6745f0c2a1b2c3d4e5f60001"),
  email: "asha@example.com",
  name: "Asha",
  createdAt: ISODate("2026-11-20T09:00:00Z")
}

// Collection: analyses
{
  _id: ObjectId("6745f1d9a1b2c3d4e5f60042"),       // unique ID, made by MongoDB
  userId: ObjectId("6745f0c2a1b2c3d4e5f60001"),    // points to users._id (Asha)
  text: "My package arrived two weeks late and the screen was cracked. I want a refund.",
  result: {                                         // same shape as AnalysisResult today
    summary: "The customer received a late, damaged package and wants a refund.",
    sentiment: "Negative",
    topics: ["Late Delivery", "Damaged Product", "Refund Request"],
    suggestedResponse: "I'm very sorry your order arrived late and damaged…"
  },
  model: "gpt-5.5",
  createdAt: ISODate("2026-11-26T14:05:00Z")       // set by the server
}
```

**Why `result` is nested (embedded):** it's always read together with its analysis, never on its own. Keeping it inside the document means one read, and it matches the `AnalysisResult` type we already have.

**Why the user is *not* nested:** see [section 5](#5-how-can-one-user-have-many-analyses). Each analysis points to its user with `userId`.

### Indexes (for speed)

```js
db.analyses.createIndex({ userId: 1, createdAt: -1 });   // "my analyses, by date"
db.users.createIndex({ email: 1 }, { unique: true });    // no two users with the same email
```

### Examples of each operation

`me` is the signed-in user's ID, taken from the session on the server.

```js
// CREATE: save a new analysis (replaces addToHistory)
db.analyses.insertOne({
  userId: me,
  text: "Thanks for the quick delivery!",
  result: { summary: "…", sentiment: "Positive", topics: ["Delivery"], suggestedResponse: "…" },
  model: "gpt-5.5",
  createdAt: new Date(),
});

// RETRIEVE: my latest 20 analyses (replaces useHistory)
db.analyses.find({ userId: me }).sort({ createdAt: -1 }).limit(20);

// RETRIEVE ONE: open a single analysis
db.analyses.findOne({ _id: analysisId, userId: me });

// SEARCH + FILTER + SORT: replaces filterAndSortHistory
// "Negative, mentioning 'refund', oldest first"
db.analyses.find({
  userId: me,
  "result.sentiment": "Negative",
  $or: [
    { text: { $regex: "refund", $options: "i" } },               // "i" = ignore case
    { "result.summary": { $regex: "refund", $options: "i" } },
  ],
}).sort({ createdAt: 1 }).limit(20);

// DELETE ONE: replaces deleteFromHistory(id)
db.analyses.deleteOne({ _id: analysisId, userId: me });

// CLEAR HISTORY: replaces clearHistory()
db.analyses.deleteMany({ userId: me });
```

**Note:** MongoDB doesn't force documents to have the right fields. We must keep checking the shape in our code, as we already do with Zod in `lib/analyzer.ts`. We can also add a MongoDB schema validator.

> **Takeaway:** in MongoDB, an analysis is one document very similar to today's `HistoryItem`, plus `userId`. Each history function maps to one MongoDB command.

---

## 10. The design in PostgreSQL [Proposed]

> **Think first:** a table cell holds one value. Where do the nested `result` fields and the `topics` list go?

In PostgreSQL we **flatten** `result` into separate columns (`summary`, `sentiment`, …), and store `topics` in a PostgreSQL **array** column.

> **[Exists today] The tables are now set up.** They're in a Supabase PostgreSQL 17 database, created by [`db/schema.sql`](db/schema.sql). Run `npm run db:setup`. It's safe to run again, and afterwards it runs 18 checks (structure, relationships, operations, rejected bad data) inside a transaction that is rolled back, so no test data is left. **The app doesn't read or write these tables yet.** Connecting it is the next stage.
>
> **Improvements made while building it**, compared with the example below:
> - **Emails are unique ignoring case:** a unique index on `lower(email)`. A plain `UNIQUE` would allow `Asha@x.com` and `asha@x.com` as two users.
> - **More rules enforced by the database:** 1 to 5 `topics`, `summary` and `suggested_response` can't be blank, and a basic email format check. They match what `lib/analyzer.ts` already guarantees.
> - **Row Level Security switched on, with no policies.** Supabase automatically publishes `public` tables through a REST API that anyone with the project's public key can call. RLS without policies blocks that API completely, while our server, which connects as the database owner, can still use the tables. Per-user policies (`user_id = auth.uid()`) come with sign-in.
> - **Comments on tables and columns**, so they explain themselves in Supabase's Table Editor.
> - `users.id` is a normal `uuid`, so when Supabase Auth is added, each row can be given the same id as its `auth.users` account.

### Example table structure

```sql
CREATE TABLE users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),  -- unique ID, made by the database
  email       text NOT NULL UNIQUE,
  name        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE analyses (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- foreign key
  text                text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 5000),
  summary             text NOT NULL,
  sentiment           text NOT NULL CHECK (sentiment IN ('Positive', 'Negative', 'Neutral')),
  topics              text[] NOT NULL,          -- a list, e.g. {"Late Delivery","Refund Request"}
  suggested_response  text NOT NULL,
  model               text NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now()   -- set by the database
);

CREATE INDEX analyses_user_created_idx ON analyses (user_id, created_at DESC);
```

What the table looks like with data:

| id | user_id | text | summary | sentiment | topics | suggested_response | model | created_at |
|---|---|---|---|---|---|---|---|---|
| `9f1c…` | `3a7e…` (Asha) | My package arrived two weeks late… | The customer received a late… | Negative | {Late Delivery, Damaged Product, Refund Request} | I'm very sorry… | gpt-5.5 | 2026-11-26 14:05 |
| `b27d…` | `3a7e…` (Asha) | Thanks for the quick delivery! | Happy customer thanks the team… | Positive | {Fast Delivery, Gratitude} | Thank you so much… | gpt-5.5 | 2026-11-25 10:12 |

**What each rule does for us:**

- `PRIMARY KEY` makes every `id` unique.
- `REFERENCES users(id)` is the foreign key. You can't save an analysis for a user who doesn't exist.
- `ON DELETE CASCADE`: deleting a user automatically deletes their analyses.
- `CHECK (sentiment IN …)`: the database itself refuses `"Happy"`. It's the same rule as our `Sentiment` type.
- `CHECK (char_length(text) BETWEEN 1 AND 5000)` is the same rule as `MAX_TEXT_LENGTH` in `lib/types.ts`.
- `NOT NULL` means a required field can't be left empty.

**Why topics are an array, not a separate table:** topics are only displayed, never searched on their own. An array keeps it simple. If we later wanted "show all analyses tagged *Refund Request*", we could move topics into their own table.

### Examples of each operation

`$1`, `$2`… are **parameters**. The server fills them in safely, which prevents injection. `$1` is always the signed-in user's ID.

```sql
-- CREATE: save a new analysis (replaces addToHistory)
INSERT INTO analyses (user_id, text, summary, sentiment, topics, suggested_response, model)
VALUES ($1, 'Thanks for the quick delivery!', '…', 'Positive', ARRAY['Delivery'], '…', 'gpt-5.5')
RETURNING id, created_at;

-- RETRIEVE: my latest 20 analyses (replaces useHistory)
SELECT * FROM analyses
WHERE user_id = $1
ORDER BY created_at DESC
LIMIT 20;

-- SEARCH + FILTER + SORT: replaces filterAndSortHistory
-- "Negative, mentioning 'refund', oldest first"
SELECT * FROM analyses
WHERE user_id = $1
  AND sentiment = 'Negative'                                -- leave out for "All"
  AND (text ILIKE '%refund%' OR summary ILIKE '%refund%')   -- ILIKE = ignore case; leave out if search is empty
ORDER BY created_at ASC
LIMIT 20;

-- DELETE ONE: replaces deleteFromHistory(id)
DELETE FROM analyses WHERE id = $2 AND user_id = $1;

-- CLEAR HISTORY: replaces clearHistory()
DELETE FROM analyses WHERE user_id = $1;
```

**About Supabase:** Supabase is PostgreSQL with sign-in built in. It can add one more safety layer called **Row Level Security**: a rule inside the database that says "a user can only see rows where `user_id` is their own ID". Then even a buggy query can't leak someone else's data.

> **Takeaway:** in PostgreSQL, an analysis is one row in a fixed-shape table. The nested `result` becomes columns, and the database itself enforces our rules with `CHECK`, `NOT NULL` and foreign keys.

---

## All operations side by side

| Operation | Today: localStorage [Exists today] | MongoDB [Proposed] | PostgreSQL [Proposed] |
|---|---|---|---|
| Create | `addToHistory(text, result)` | `insertOne({...})` | `INSERT INTO analyses …` |
| Retrieve | `useHistory()` | `find({ userId })` + `sort` + `limit` | `SELECT … WHERE user_id = $1 ORDER BY … LIMIT` |
| Search | `filterAndSortHistory`: `.includes()` | `$regex` with option `"i"` | `ILIKE '%word%'` |
| Filter | `filterAndSortHistory`: `===` | `"result.sentiment": "Negative"` | `AND sentiment = 'Negative'` |
| Sort | `filterAndSortHistory`: `.sort()` | `.sort({ createdAt: -1 or 1 })` | `ORDER BY created_at DESC or ASC` |
| Delete one | `deleteFromHistory(id)` | `deleteOne({ _id, userId })` | `DELETE … WHERE id = $2 AND user_id = $1` |
| Clear all | `clearHistory()` | `deleteMany({ userId })` | `DELETE … WHERE user_id = $1` |

---

## 11. Migration plan: from localStorage to a database [Proposed]

> **Think first:** which files would need to change? Could `RecentAnalyses.tsx` stay exactly the same?

### Today vs later

```mermaid
flowchart LR
    subgraph Today["TODAY (exists)"]
        P1["page.tsx"] --> H1["lib/history.ts"] --> LS[("localStorage<br/>5 items, one browser")]
        P1 -- "POST /api/analyze" --> A1["route.ts → OpenAI"]
    end
    subgraph Later["LATER (proposed)"]
        P2["page.tsx"] --> H2["lib/history.ts<br/>now calls the API"]
        H2 -- "GET / DELETE /api/analyses" --> S["server routes<br/>+ sign-in → userId"]
        P2 -- "POST /api/analyze<br/>(server also saves it)" --> S
        S --> R["lib/analysesRepo.ts<br/>only file that talks to the DB"] --> DB[("Database<br/>users + analyses")]
    end
```

### The steps, in order

| Step | What we do | Why |
|---|---|---|
| **1. Pick the database** | Choose MongoDB, Firebase or Supabase | This document works for all of them |
| **2. Add sign-in (authentication)** | Users create accounts and sign in | Without it there is no trustworthy `userId` (see [section 4](#4-what-is-a-user-id-and-why-might-we-need-it)) |
| **3. Create the tables or collections** | `users` and `analyses`, with the indexes above | The structure from sections 9 and 10 |
| **4. Add one data file** | `lib/analysesRepo.ts`, with `createAnalysis`, `listAnalyses`, `deleteAnalysis` and `clearAnalyses`, server-only | Only this file talks to the database, the same way only `lib/analyzer.ts` talks to OpenAI. Switching databases later changes one file. |
| **5. Save on the server** | After a successful AI call, `/api/analyze` saves the analysis with the session's `userId` | The server saves exactly what OpenAI returned, so nobody can store a fake analysis. It's also one request instead of two. |
| **6. Add history routes** | `GET /api/analyses?q=&sentiment=&sort=` and `DELETE /api/analyses/:id`, plus `DELETE /api/analyses` to clear | They replace reading and deleting from localStorage |
| **7. Change `lib/history.ts`** | Its functions call these routes instead of localStorage. The names stay the same. | `page.tsx` barely changes. `RecentAnalyses.tsx` doesn't change, because it only receives `items` and reports clicks. |
| **8. Move search, filter and sort to the server** | Send the three choices as URL parameters, and the database runs them | Works for thousands of records. Wait about 300 ms after typing before searching, so we don't send a request per keystroke. |
| **9. Bring over old history (optional)** | On first sign-in, offer to upload the up to 5 items in localStorage, then clear the key | Users don't lose their recent work |
| **10. Remove the 5-item limit** | Add a "Load more" button, 20 at a time | The limit only existed because localStorage is small |

### What stays the same

- The OpenAI integration (`lib/analyzer.ts`): the same prompt, schema and error handling.
- The `AnalysisResult` type and the result cards.
- Opening a saved analysis still makes **no AI call**. The stored result is loaded from the database instead of localStorage.

### New things we must handle

- **Loading and errors for history.** localStorage is instant and never fails. A network request can be slow or fail, so the history list needs a loading state and an error message.
- **Privacy.** Users' texts, such as emails and complaints, will now be stored on our server. We should tell users what we store, let them delete it (we already can), and delete everything when an account is deleted.
- **Secrets.** The database connection string goes in `.env.local` on the server only, exactly like `OPENAI_API_KEY`. It never gets a `NEXT_PUBLIC_` prefix.

> **Takeaway:** add sign-in and a database together, keep all database code in one server file, and let the server save analyses. Because the code is already split into small parts, the UI barely changes.

---

## 12. Decisions and open questions

### Decisions in this design

| Decision | Reason |
|---|---|
| Two entities, `users` and `analyses`, one-to-many | That's all the app needs |
| Each analysis stores `userId`. The user doesn't store a list of analyses. | Histories grow without limit. Small, separate records are easy to add, delete and search. |
| The database creates the `id` | Guaranteed unique. Text and time are not. |
| The server sets `userId` and `createdAt` | The browser can't be trusted for identity or time |
| The server saves the analysis inside `/api/analyze` | Only real AI results get stored |
| Every query includes `userId = me`, plus an index on `(userId, createdAt)` | Privacy between users, and fast "my history by date" |
| Hard delete | Matches what "Delete" means today |
| One data file (`lib/analysesRepo.ts`) | The database choice affects one file only |

### Open questions for the team

1. **Duplicates:** today, analyzing the same text again replaces the old copy. In the database, keep every analysis, or still only one per text? I recommend keeping every analysis, because a re-run can give a different result.
2. **Retention:** keep history forever, or delete analyses older than, for example, 90 days?
3. **Limits:** a maximum number of analyses per user?
4. **Delete:** hard delete, as recommended, or soft delete with an undo period?
5. **Database:** MongoDB, Firebase or Supabase?

---

## 13. Check your understanding

Try to answer each question in your own words, using this app as the example. Then open the answer.

<details>
<summary><b>1.</b> In one sentence, what is a data model? Name the two entities in this app's proposed data model.</summary>

A data model is a plan of what data we store, what each piece looks like, and how the pieces connect. The two entities are **User** and **Analysis**.
</details>

<details>
<summary><b>2.</b> Which fields does an Analysis record need so the app can show it again without calling OpenAI?</summary>

`text`, `summary`, `sentiment`, `topics`, `suggestedResponse` and `createdAt`. Add `id`, `userId` and `model` for the database version.
</details>

<details>
<summary><b>3.</b> Why can't we use the analysis <code>text</code> as its unique ID?</summary>

The same text can be analyzed more than once, by the same user or by different users. An ID must belong to exactly one record.
</details>

<details>
<summary><b>4.</b> Today the app has no User ID. Why does it work without one, and why would a database need one?</summary>

localStorage already belongs to one browser, so the browser keeps people's history apart. A database is one shared place for everyone, so each analysis needs a `userId` label saying whose it is.
</details>

<details>
<summary><b>5.</b> Where must the <code>userId</code> come from, and why not from the browser?</summary>

From the sign-in session, read on the server. If the browser sent it (for example `?userId=123`), anyone could change the number and read or delete someone else's history.
</details>

<details>
<summary><b>6.</b> Should we store a list of analyses inside the user record, or a <code>userId</code> on each analysis? Why?</summary>

A `userId` on each analysis. A list inside the user would grow forever, slowing the user record down (and hitting MongoDB's 16 MB limit), and deleting one analysis would mean rewriting the whole list.
</details>

<details>
<summary><b>7.</b> Which function does search, filter and sort today, and where will that work happen with a database?</summary>

`filterAndSortHistory()` in `lib/historyFilters.ts`, in the browser. With a database, the database does it on the server, for one user, and returns one page of results.
</details>

<details>
<summary><b>8.</b> When deleting an analysis, why does the query check both <code>id</code> and <code>userId</code>?</summary>

So users can delete only their own analyses. Checking only `id` would let someone delete another person's analysis by guessing its ID.
</details>

<details>
<summary><b>9.</b> Match the words: collection, document, field ↔ table, row, column. Which kind of database is more flexible, and which enforces structure?</summary>

Collection ↔ table, document ↔ row, field ↔ column. MongoDB (documents) is more flexible. PostgreSQL (tables) enforces structure with fixed columns, types and `CHECK` rules.
</details>

<details>
<summary><b>10.</b> In the migration plan, why does the <b>server</b> save the analysis inside <code>/api/analyze</code>, instead of the browser calling a separate "save" endpoint?</summary>

The server saves exactly what OpenAI returned, so nobody can store a fake analysis. It also takes one request instead of two.
</details>
