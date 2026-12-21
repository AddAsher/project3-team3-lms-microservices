-- Demo content for dev, test and stage (P3-ENV-001). NEVER loaded in prod: only profiles that add
-- classpath:db/seed/dev to spring.flyway.locations run this file (config-repo content-service-dev.yml and
-- content-service-stage.yml). The test suite runs it in SeedDataIntegrationTest.
--
-- Flyway repeatable migration: it runs again whenever this file changes, so every insert is idempotent
-- (ON CONFLICT DO NOTHING, or NOT EXISTS where a deferrable constraint can't be an ON CONFLICT arbiter) and
-- nothing in it depends on the clock. Rows that users changed or deleted since are left alone.
--
-- Fixed UUIDs (see the README, "Sample data"):
--   users       00000000-0000-4000-8000-0000000000NN   docs/SEED_USERS.md (NN = P2 user id)
--   courses     00000000-0000-4000-8100-0000000000CC   CC = position in P2 demo-courses.sql (course-service seed)
--   modules     00000000-0000-4000-8200-00000000CCMM
--   lessons     00000000-0000-4000-8300-000000CCMMLL
--   progress    00000000-0000-4000-8400-0000NNCCMMLL
--   enrolments  00000000-0000-4000-8500-00000000NNCC   enrolment id in enrolment-assessment-service
--
-- synced_at is an old fixed time, so a real event from course-service or enrolment-assessment-service
-- for the same course or enrolment always replaces the seeded copy.
-- Lesson media on media.lms.test and files.lms.test are placeholders (.test never resolves).

-- The 12 P2 demo courses (11 published, 1 draft), with their trainers.
INSERT INTO course_ref (course_id, status, trainer_id, synced_at)
VALUES
    ('00000000-0000-4000-8100-000000000001', 'PUBLISHED', '00000000-0000-4000-8000-000000000003', TIMESTAMPTZ '2026-09-01 00:00:00+00'),  -- Java Fundamentals
    ('00000000-0000-4000-8100-000000000002', 'PUBLISHED', '00000000-0000-4000-8000-000000000004', TIMESTAMPTZ '2026-09-01 00:00:00+00'),  -- React Development
    ('00000000-0000-4000-8100-000000000003', 'PUBLISHED', '00000000-0000-4000-8000-000000000005', TIMESTAMPTZ '2026-09-01 00:00:00+00'),  -- Database Essentials
    ('00000000-0000-4000-8100-000000000004', 'PUBLISHED', '00000000-0000-4000-8000-000000000006', TIMESTAMPTZ '2026-09-01 00:00:00+00'),  -- Python for Data Analysis
    ('00000000-0000-4000-8100-000000000005', 'PUBLISHED', '00000000-0000-4000-8000-000000000007', TIMESTAMPTZ '2026-09-01 00:00:00+00'),  -- Cloud Foundations
    ('00000000-0000-4000-8100-000000000006', 'PUBLISHED', '00000000-0000-4000-8000-000000000007', TIMESTAMPTZ '2026-09-01 00:00:00+00'),  -- Cybersecurity Basics
    ('00000000-0000-4000-8100-000000000007', 'PUBLISHED', '00000000-0000-4000-8000-000000000004', TIMESTAMPTZ '2026-09-01 00:00:00+00'),  -- TypeScript Essentials
    ('00000000-0000-4000-8100-000000000008', 'PUBLISHED', '00000000-0000-4000-8000-000000000005', TIMESTAMPTZ '2026-09-01 00:00:00+00'),  -- SQL Query Workshop
    ('00000000-0000-4000-8100-000000000009', 'PUBLISHED', '00000000-0000-4000-8000-000000000006', TIMESTAMPTZ '2026-09-01 00:00:00+00'),  -- Responsive Web Design
    ('00000000-0000-4000-8100-000000000010', 'PUBLISHED', '00000000-0000-4000-8000-000000000006', TIMESTAMPTZ '2026-09-01 00:00:00+00'),  -- Object-Oriented Python
    ('00000000-0000-4000-8100-000000000011', 'PUBLISHED', '00000000-0000-4000-8000-000000000007', TIMESTAMPTZ '2026-09-01 00:00:00+00'),  -- Introduction to Machine Learning
    ('00000000-0000-4000-8100-000000000012', 'DRAFT', '00000000-0000-4000-8000-000000000003', TIMESTAMPTZ '2026-09-01 00:00:00+00')  -- Advanced Spring Boot
ON CONFLICT (course_id) DO NOTHING;

-- Three modules per course. Skipped if the course already has an active module at that position.
INSERT INTO course_module (id, course_id, position, title, description)
SELECT v.id::uuid, v.course_id::uuid, v.position, v.title, v.description
FROM (VALUES
    ('00000000-0000-4000-8200-000000000101', '00000000-0000-4000-8100-000000000001', 1, 'Java basics', 'Set up a JDK and write your first classes for the inventory tracker.'),
    ('00000000-0000-4000-8200-000000000102', '00000000-0000-4000-8100-000000000001', 2, 'Collections', 'Store and look up products with the collections framework.'),
    ('00000000-0000-4000-8200-000000000103', '00000000-0000-4000-8100-000000000001', 3, 'Testing the tracker', 'Check stock rules before recording changes.'),
    ('00000000-0000-4000-8200-000000000201', '00000000-0000-4000-8100-000000000002', 1, 'Components', 'Split the help-desk queue into components.'),
    ('00000000-0000-4000-8200-000000000202', '00000000-0000-4000-8100-000000000002', 2, 'State and events', 'Filter tickets as the user types.'),
    ('00000000-0000-4000-8200-000000000203', '00000000-0000-4000-8100-000000000002', 3, 'Feedback', 'Tell users what happened.'),
    ('00000000-0000-4000-8200-000000000301', '00000000-0000-4000-8100-000000000003', 1, 'Relational design', 'Model the library: books, members and loans.'),
    ('00000000-0000-4000-8200-000000000302', '00000000-0000-4000-8100-000000000003', 2, 'SQL basics', 'Create the schema and query it.'),
    ('00000000-0000-4000-8200-000000000303', '00000000-0000-4000-8100-000000000003', 3, 'Integrity', 'Keep loans consistent.'),
    ('00000000-0000-4000-8200-000000000401', '00000000-0000-4000-8100-000000000004', 1, 'Loading data', 'Read the retail CSV export.'),
    ('00000000-0000-4000-8200-000000000402', '00000000-0000-4000-8100-000000000004', 2, 'Summaries', 'Build the weekly sales summary.'),
    ('00000000-0000-4000-8200-000000000403', '00000000-0000-4000-8100-000000000004', 3, 'Reporting', 'Share the results.'),
    ('00000000-0000-4000-8200-000000000501', '00000000-0000-4000-8100-000000000005', 1, 'Cloud concepts', 'Plan a deployment for an appointment booking service.'),
    ('00000000-0000-4000-8200-000000000502', '00000000-0000-4000-8100-000000000005', 2, 'Building for the cloud', 'Make the service easy to deploy and scale.'),
    ('00000000-0000-4000-8200-000000000503', '00000000-0000-4000-8100-000000000005', 3, 'Operations', 'Run the service day to day.'),
    ('00000000-0000-4000-8200-000000000601', '00000000-0000-4000-8100-000000000006', 1, 'Threats', 'Know what the onboarding checklist protects against.'),
    ('00000000-0000-4000-8200-000000000602', '00000000-0000-4000-8100-000000000006', 2, 'Web risks', 'Understand the most common web application risks.'),
    ('00000000-0000-4000-8200-000000000603', '00000000-0000-4000-8100-000000000006', 3, 'Onboarding checklist', 'Put it together for a new team.'),
    ('00000000-0000-4000-8200-000000000701', '00000000-0000-4000-8100-000000000007', 1, 'Types', 'Add type safety to the expense tracker.'),
    ('00000000-0000-4000-8200-000000000702', '00000000-0000-4000-8100-000000000007', 2, 'Working with types', 'Model data precisely.'),
    ('00000000-0000-4000-8200-000000000703', '00000000-0000-4000-8100-000000000007', 3, 'Migrating', 'Convert the tracker step by step.'),
    ('00000000-0000-4000-8200-000000000801', '00000000-0000-4000-8100-000000000008', 1, 'Filtering and sorting', 'Answer simple questions about orders.'),
    ('00000000-0000-4000-8200-000000000802', '00000000-0000-4000-8100-000000000008', 2, 'Joins and grouping', 'Combine customers, orders and products.'),
    ('00000000-0000-4000-8200-000000000803', '00000000-0000-4000-8100-000000000008', 3, 'Advanced queries', 'Rank and compare.'),
    ('00000000-0000-4000-8200-000000000901', '00000000-0000-4000-8100-000000000009', 1, 'Layout', 'Lay out the community events page.'),
    ('00000000-0000-4000-8200-000000000902', '00000000-0000-4000-8100-000000000009', 2, 'Responsive design', 'Adapt to every screen.'),
    ('00000000-0000-4000-8200-000000000903', '00000000-0000-4000-8100-000000000009', 3, 'Polish', 'Make the page fast and accessible.'),
    ('00000000-0000-4000-8200-000000001001', '00000000-0000-4000-8100-000000000010', 1, 'Classes', 'Model vehicles and reservations.'),
    ('00000000-0000-4000-8200-000000001002', '00000000-0000-4000-8100-000000000010', 2, 'Inheritance and composition', 'Share behaviour between vehicle types.'),
    ('00000000-0000-4000-8200-000000001003', '00000000-0000-4000-8100-000000000010', 3, 'The reservation workflow', 'Book, change and cancel.'),
    ('00000000-0000-4000-8200-000000001101', '00000000-0000-4000-8100-000000000011', 1, 'The problem', 'Predict late deliveries.'),
    ('00000000-0000-4000-8200-000000001102', '00000000-0000-4000-8100-000000000011', 2, 'Training', 'Fit and compare models.'),
    ('00000000-0000-4000-8200-000000001103', '00000000-0000-4000-8100-000000000011', 3, 'Evaluation', 'Know how good the model is.'),
    ('00000000-0000-4000-8200-000000001201', '00000000-0000-4000-8100-000000000012', 1, 'REST APIs', 'Build the service requests API.'),
    ('00000000-0000-4000-8200-000000001202', '00000000-0000-4000-8100-000000000012', 2, 'Data access', 'Persist service requests.'),
    ('00000000-0000-4000-8200-000000001203', '00000000-0000-4000-8100-000000000012', 3, 'Production readiness', 'Get ready to run it.')
) AS v (id, course_id, position, title, description)
JOIN course_ref c ON c.course_id = v.course_id::uuid
WHERE NOT EXISTS (SELECT 1 FROM course_module m
                   WHERE m.id = v.id::uuid
                      OR (m.course_id = v.course_id::uuid AND m.position = v.position AND m.is_active));

-- Two lessons per module: required VIDEO and ARTICLE, then a required LINK to official docs and an
-- optional PDF, then a required VIDEO and an optional ARTICLE. body_text feeds AI quiz drafting.
INSERT INTO lesson (id, module_id, position, title, lesson_type, resource_url, duration_minutes, required,
                    description, body_text)
SELECT v.id::uuid, v.module_id::uuid, v.position, v.title, v.lesson_type, v.resource_url, v.duration_minutes,
       v.required, v.description, v.body_text
FROM (VALUES
    ('00000000-0000-4000-8300-000000010101', '00000000-0000-4000-8200-000000000101', 1, 'Installing a JDK and running Java', 'VIDEO',
     'https://media.lms.test/java-fundamentals/m1-l1.mp4', 12, TRUE, 'Get a working toolchain.',
     'A Java program is compiled by javac into bytecode and run on the Java Virtual Machine with the java command. Install a current JDK, check it with java -version, and run a class that prints a greeting. Every application starts in a public static void main(String[] args) method.'),
    ('00000000-0000-4000-8300-000000010102', '00000000-0000-4000-8200-000000000101', 2, 'Classes, fields and constructors', 'ARTICLE',
     'https://dev.java/learn/', 10, TRUE, 'Model a product for the shop.',
     'A class groups state and behaviour. The Product class keeps a name, a SKU and a quantity in private fields. A constructor sets those fields and rejects a negative quantity by throwing IllegalArgumentException, so an object can never exist in an invalid state.'),
    ('00000000-0000-4000-8300-000000010201', '00000000-0000-4000-8200-000000000102', 1, 'The Java collections tutorial', 'LINK',
     'https://dev.java/learn/', NULL::int, TRUE, 'Official reading on lists, sets and maps.',
     'A List keeps items in order and allows duplicates, a Set rejects duplicates, and a Map stores values by key. The inventory keeps products in a Map<String, Product> keyed by SKU, so finding a product is fast.'),
    ('00000000-0000-4000-8300-000000010202', '00000000-0000-4000-8200-000000000102', 2, 'Collections cheat sheet', 'PDF',
     'https://files.lms.test/java-fundamentals/m2-l2.pdf', 15, FALSE, 'Printable summary of the common collection types.',
     'ArrayList suits ordered lists that grow; HashMap gives constant-time lookups by key; TreeMap keeps keys sorted. Prefer interfaces such as List and Map in declarations so the implementation can change later.'),
    ('00000000-0000-4000-8300-000000010301', '00000000-0000-4000-8200-000000000103', 1, 'Testing low-stock and invalid input', 'VIDEO',
     'https://media.lms.test/java-fundamentals/m3-l1.mp4', 18, TRUE, 'Write unit tests for the edge cases.',
     'Unit tests check one behaviour at a time. Test that removing more stock than is available fails, that a quantity at or below the reorder level is reported as low stock, and that blank SKUs are rejected.'),
    ('00000000-0000-4000-8300-000000010302', '00000000-0000-4000-8200-000000000103', 2, 'Exceptions in practice', 'ARTICLE',
     'https://dev.java/learn/', 12, FALSE, 'When to throw and when to return a result.',
     'Throw an exception for a programming error or an impossible request, such as a negative adjustment. Return a result for expected outcomes, such as a search that finds nothing.'),
    ('00000000-0000-4000-8300-000000020101', '00000000-0000-4000-8200-000000000201', 1, 'Thinking in components', 'VIDEO',
     'https://media.lms.test/react-development/m1-l1.mp4', 12, TRUE, 'Break the ticket screen into parts.',
     'A React component is a function that returns markup. The ticket dashboard splits into a SearchBar, a StatusFilter, a TicketList and a TicketRow, and each component does one job.'),
    ('00000000-0000-4000-8300-000000020102', '00000000-0000-4000-8200-000000000201', 2, 'Passing data with props', 'ARTICLE',
     'https://react.dev/learn', 10, TRUE, 'Send ticket data down the tree.',
     'Props are the inputs of a component. The TicketList receives the tickets as a prop and renders one TicketRow per ticket, using the ticket id as the key so React can track rows between renders.'),
    ('00000000-0000-4000-8300-000000020201', '00000000-0000-4000-8200-000000000202', 1, 'Managing state', 'LINK',
     'https://react.dev/learn', NULL::int, TRUE, 'Official guide to state in React.',
     'State is data that changes over time. Keep the search text and the selected status in state with useState, and derive the visible tickets from them instead of storing a second filtered copy.'),
    ('00000000-0000-4000-8300-000000020202', '00000000-0000-4000-8200-000000000202', 2, 'Hooks reference card', 'PDF',
     'https://files.lms.test/react-development/m2-l2.pdf', 15, FALSE, 'Printable summary of the built-in hooks.',
     'useState stores a value between renders, useEffect synchronises with something outside React, and useMemo caches an expensive calculation until its inputs change.'),
    ('00000000-0000-4000-8300-000000020301', '00000000-0000-4000-8200-000000000203', 1, 'Empty states and loading', 'VIDEO',
     'https://media.lms.test/react-development/m3-l1.mp4', 18, TRUE, 'Show helpful messages when there is nothing to list.',
     'When a search returns no tickets, show a message that names the search and offers to clear the filters. While data loads, show a placeholder so the layout does not jump.'),
    ('00000000-0000-4000-8300-000000020302', '00000000-0000-4000-8200-000000000203', 2, 'Accessible forms', 'ARTICLE',
     'https://react.dev/learn', 12, FALSE, 'Make the filters usable with a keyboard and screen reader.',
     'Give every input a visible label, keep focus order logical, and announce result counts with an aria-live region.'),
    ('00000000-0000-4000-8300-000000030101', '00000000-0000-4000-8200-000000000301', 1, 'Tables, keys and relationships', 'VIDEO',
     'https://media.lms.test/database-essentials/m1-l1.mp4', 12, TRUE, 'Identify entities and how they connect.',
     'Each entity becomes a table with a primary key. A loan links one member to one book copy, so the loans table holds foreign keys to members and copies.'),
    ('00000000-0000-4000-8300-000000030102', '00000000-0000-4000-8200-000000000301', 2, 'Normalisation', 'ARTICLE',
     'https://www.postgresql.org/docs/current/tutorial.html', 10, TRUE, 'Remove repeated data.',
     'Store each fact once. Authors move to their own table and a book_authors table links books to authors, so correcting an author name changes one row.'),
    ('00000000-0000-4000-8300-000000030201', '00000000-0000-4000-8200-000000000302', 1, 'The PostgreSQL tutorial', 'LINK',
     'https://www.postgresql.org/docs/current/tutorial.html', NULL::int, TRUE, 'Official introduction to SQL in PostgreSQL.',
     'CREATE TABLE defines columns and constraints, INSERT adds rows, and SELECT reads them. Constraints such as NOT NULL, UNIQUE and CHECK keep bad data out at the source.'),
    ('00000000-0000-4000-8300-000000030202', '00000000-0000-4000-8200-000000000302', 2, 'SQL syntax sheet', 'PDF',
     'https://files.lms.test/database-essentials/m2-l2.pdf', 15, FALSE, 'Printable summary of common statements.',
     'SELECT columns FROM table WHERE condition ORDER BY column. JOIN combines tables on matching keys; GROUP BY with COUNT or SUM summarises rows.'),
    ('00000000-0000-4000-8300-000000030301', '00000000-0000-4000-8200-000000000303', 1, 'Transactions', 'VIDEO',
     'https://media.lms.test/database-essentials/m3-l1.mp4', 18, TRUE, 'Group changes that must succeed together.',
     'A transaction makes several changes atomic. Checking out a book inserts a loan and marks the copy as on loan; if either step fails, the transaction rolls back and neither change is kept.'),
    ('00000000-0000-4000-8300-000000030302', '00000000-0000-4000-8200-000000000303', 2, 'Indexes', 'ARTICLE',
     'https://www.postgresql.org/docs/current/tutorial.html', 12, FALSE, 'Make common lookups fast.',
     'An index speeds up searches on a column at the cost of slower writes. Index the foreign keys used in joins and the columns members search by, such as title.'),
    ('00000000-0000-4000-8300-000000040101', '00000000-0000-4000-8200-000000000401', 1, 'DataFrames', 'VIDEO',
     'https://media.lms.test/python-data-analysis/m1-l1.mp4', 12, TRUE, 'Load a CSV file into pandas.',
     'pandas.read_csv loads a file into a DataFrame, a table with named columns. Parse the order date column as dates and check the column types with df.dtypes before analysing anything.'),
    ('00000000-0000-4000-8300-000000040102', '00000000-0000-4000-8200-000000000401', 2, 'Cleaning data', 'ARTICLE',
     'https://pandas.pydata.org/docs/getting_started/index.html', 10, TRUE, 'Fix missing and inconsistent values.',
     'Drop exact duplicates, fill or remove missing prices, and normalise product names with str.strip and str.lower so the same product is counted once.'),
    ('00000000-0000-4000-8300-000000040201', '00000000-0000-4000-8200-000000000402', 1, 'pandas getting started', 'LINK',
     'https://pandas.pydata.org/docs/getting_started/index.html', NULL::int, TRUE, 'Official introduction to pandas.',
     'groupby splits rows into groups and an aggregation such as sum combines each group. Resample by week on the order date to get weekly revenue.'),
    ('00000000-0000-4000-8300-000000040202', '00000000-0000-4000-8200-000000000402', 2, 'Aggregation cheat sheet', 'PDF',
     'https://files.lms.test/python-data-analysis/m2-l2.pdf', 15, FALSE, 'Printable summary of groupby and pivot tables.',
     'df.groupby(key).agg(total=("amount", "sum")) names the result column. pivot_table spreads one column into several, for example revenue per category per week.'),
    ('00000000-0000-4000-8300-000000040301', '00000000-0000-4000-8200-000000000403', 1, 'Charts with pandas', 'VIDEO',
     'https://media.lms.test/python-data-analysis/m3-l1.mp4', 18, TRUE, 'Plot weekly revenue.',
     'DataFrame.plot draws a chart with matplotlib. A line chart suits revenue over time; label the axes and start the y axis at zero so changes are not exaggerated.'),
    ('00000000-0000-4000-8300-000000040302', '00000000-0000-4000-8200-000000000403', 2, 'Exporting results', 'ARTICLE',
     'https://pandas.pydata.org/docs/getting_started/index.html', 12, FALSE, 'Write the summary for the shop owner.',
     'to_csv and to_excel write the summary table. Round currency to two decimals and sort weeks oldest first.'),
    ('00000000-0000-4000-8300-000000050101', '00000000-0000-4000-8200-000000000501', 1, 'Service models', 'VIDEO',
     'https://media.lms.test/cloud-foundations/m1-l1.mp4', 12, TRUE, 'IaaS, PaaS and SaaS compared.',
     'With IaaS you manage virtual machines; with PaaS the platform runs your code; with SaaS you use finished software. A small booking service fits PaaS: less to operate, scaling built in.'),
    ('00000000-0000-4000-8300-000000050102', '00000000-0000-4000-8200-000000000501', 2, 'Regions and availability zones', 'ARTICLE',
     'https://12factor.net/', 10, TRUE, 'Place the service close to users.',
     'A region is a geographic area; availability zones are separate data centres inside it. Run instances in at least two zones so one failure does not take the service down.'),
    ('00000000-0000-4000-8300-000000050201', '00000000-0000-4000-8200-000000000502', 1, 'The twelve-factor app', 'LINK',
     'https://12factor.net/', NULL::int, TRUE, 'Principles for cloud-ready services.',
     'Keep configuration in the environment, treat backing services such as databases as attached resources, and keep processes stateless so any instance can serve any request.'),
    ('00000000-0000-4000-8300-000000050202', '00000000-0000-4000-8200-000000000502', 2, 'Deployment checklist', 'PDF',
     'https://files.lms.test/cloud-foundations/m2-l2.pdf', 15, FALSE, 'Printable pre-release checklist.',
     'Health checks configured, secrets in a secret store, logs shipped centrally, backups tested, and a rollback plan written down before the first release.'),
    ('00000000-0000-4000-8300-000000050301', '00000000-0000-4000-8200-000000000503', 1, 'Monitoring and alerts', 'VIDEO',
     'https://media.lms.test/cloud-foundations/m3-l1.mp4', 18, TRUE, 'Know when bookings fail.',
     'Track request rate, error rate and latency for the booking API. Alert on symptoms users feel, such as failed bookings, rather than on every CPU spike.'),
    ('00000000-0000-4000-8300-000000050302', '00000000-0000-4000-8200-000000000503', 2, 'Cost basics', 'ARTICLE',
     'https://12factor.net/', 12, FALSE, 'Keep the bill predictable.',
     'Right-size instances, scale down outside business hours, and tag resources by team so costs can be traced.'),
    ('00000000-0000-4000-8300-000000060101', '00000000-0000-4000-8200-000000000601', 1, 'Common attacks', 'VIDEO',
     'https://media.lms.test/cybersecurity-basics/m1-l1.mp4', 12, TRUE, 'Phishing, password reuse and malware.',
     'Most breaches start with people: a phishing email, a reused password or an unpatched laptop. The onboarding checklist addresses each of these before a new starter gets access.'),
    ('00000000-0000-4000-8300-000000060102', '00000000-0000-4000-8200-000000000601', 2, 'Least privilege', 'ARTICLE',
     'https://owasp.org/www-project-top-ten/', 10, TRUE, 'Give only the access people need.',
     'Grant each role the smallest set of permissions it needs and review them regularly. Remove access the same day someone leaves.'),
    ('00000000-0000-4000-8300-000000060201', '00000000-0000-4000-8200-000000000602', 1, 'The OWASP Top 10', 'LINK',
     'https://owasp.org/www-project-top-ten/', NULL::int, TRUE, 'The standard awareness list for web risks.',
     'The OWASP Top 10 lists the most critical web application risks, such as broken access control and injection. Use it to decide what to check first in your own applications.'),
    ('00000000-0000-4000-8300-000000060202', '00000000-0000-4000-8200-000000000602', 2, 'Secure coding sheet', 'PDF',
     'https://files.lms.test/cybersecurity-basics/m2-l2.pdf', 15, FALSE, 'Printable reminders for developers.',
     'Validate input on the server, use parameterised queries, encode output, and never store passwords except as slow salted hashes such as BCrypt.'),
    ('00000000-0000-4000-8300-000000060301', '00000000-0000-4000-8200-000000000603', 1, 'Accounts and devices', 'VIDEO',
     'https://media.lms.test/cybersecurity-basics/m3-l1.mp4', 18, TRUE, 'Set a new starter up safely.',
     'Enable multi-factor authentication, issue a password manager, encrypt the laptop disk, and turn on automatic updates before the first day ends.'),
    ('00000000-0000-4000-8300-000000060302', '00000000-0000-4000-8200-000000000603', 2, 'Reporting incidents', 'ARTICLE',
     'https://owasp.org/www-project-top-ten/', 12, FALSE, 'What to do when something looks wrong.',
     'Make reporting easy and blame-free: one address or channel, a short form, and a promise of a quick response.'),
    ('00000000-0000-4000-8300-000000070101', '00000000-0000-4000-8200-000000000701', 1, 'Basic types', 'VIDEO',
     'https://media.lms.test/typescript-essentials/m1-l1.mp4', 12, TRUE, 'Annotate variables and functions.',
     'TypeScript checks types at compile time. Annotate an expense amount as number and a category as string, and the compiler rejects code that mixes them up.'),
    ('00000000-0000-4000-8300-000000070102', '00000000-0000-4000-8200-000000000701', 2, 'Interfaces', 'ARTICLE',
     'https://www.typescriptlang.org/docs/', 10, TRUE, 'Describe the shape of an expense.',
     'An interface names the fields an object must have. interface Expense { id: string; amount: number; date: string } documents the data and catches missing fields.'),
    ('00000000-0000-4000-8300-000000070201', '00000000-0000-4000-8200-000000000702', 1, 'The TypeScript handbook', 'LINK',
     'https://www.typescriptlang.org/docs/', NULL::int, TRUE, 'Official guide to the type system.',
     'Union types such as "food" | "travel" limit a value to known options, and narrowing with typeof or in lets the compiler know which case a branch handles.'),
    ('00000000-0000-4000-8300-000000070202', '00000000-0000-4000-8200-000000000702', 2, 'Type utilities sheet', 'PDF',
     'https://files.lms.test/typescript-essentials/m2-l2.pdf', 15, FALSE, 'Printable summary of Partial, Pick and Record.',
     'Partial<T> makes every field optional, Pick<T, K> keeps some fields, and Record<K, V> builds a map type such as totals per category.'),
    ('00000000-0000-4000-8300-000000070301', '00000000-0000-4000-8200-000000000703', 1, 'Strict mode', 'VIDEO',
     'https://media.lms.test/typescript-essentials/m3-l1.mp4', 18, TRUE, 'Turn on the checks that matter.',
     'Enable strict in tsconfig.json to catch null and undefined mistakes. Fix errors file by file rather than silencing them with any.'),
    ('00000000-0000-4000-8300-000000070302', '00000000-0000-4000-8200-000000000703', 2, 'Typing API responses', 'ARTICLE',
     'https://www.typescriptlang.org/docs/', 12, FALSE, 'Trust but verify data from the server.',
     'Types disappear at run time, so validate JSON from the server before treating it as an Expense.'),
    ('00000000-0000-4000-8300-000000080101', '00000000-0000-4000-8200-000000000801', 1, 'WHERE and ORDER BY', 'VIDEO',
     'https://media.lms.test/sql-query-workshop/m1-l1.mp4', 12, TRUE, 'Find the orders you need.',
     'WHERE keeps rows that match a condition and ORDER BY sorts them. Find last month''s orders over 100 dollars, newest first.'),
    ('00000000-0000-4000-8300-000000080102', '00000000-0000-4000-8200-000000000801', 2, 'NULL handling', 'ARTICLE',
     'https://www.postgresql.org/docs/current/queries.html', 10, TRUE, 'Avoid surprises with missing values.',
     'NULL means unknown, so NULL = NULL is not true. Use IS NULL and COALESCE to handle missing discount codes.'),
    ('00000000-0000-4000-8300-000000080201', '00000000-0000-4000-8200-000000000802', 1, 'Queries in PostgreSQL', 'LINK',
     'https://www.postgresql.org/docs/current/queries.html', NULL::int, TRUE, 'Official reference on SELECT.',
     'An inner join keeps matching rows from both tables; a left join keeps every row from the left table. Join orders to customers to report revenue per customer.'),
    ('00000000-0000-4000-8300-000000080202', '00000000-0000-4000-8200-000000000802', 2, 'Join diagram sheet', 'PDF',
     'https://files.lms.test/sql-query-workshop/m2-l2.pdf', 15, FALSE, 'Printable guide to join types.',
     'INNER, LEFT, RIGHT and FULL joins differ only in which unmatched rows they keep. Use GROUP BY with HAVING to filter groups, for example customers with more than five orders.'),
    ('00000000-0000-4000-8300-000000080301', '00000000-0000-4000-8200-000000000803', 1, 'Window functions', 'VIDEO',
     'https://media.lms.test/sql-query-workshop/m3-l1.mp4', 18, TRUE, 'Rank products within each category.',
     'A window function computes over related rows without collapsing them. RANK() OVER (PARTITION BY category ORDER BY revenue DESC) ranks products inside each category.'),
    ('00000000-0000-4000-8300-000000080302', '00000000-0000-4000-8200-000000000803', 2, 'Common table expressions', 'ARTICLE',
     'https://www.postgresql.org/docs/current/queries.html', 12, FALSE, 'Break a long query into steps.',
     'WITH monthly AS (...) names an intermediate result so the final SELECT reads like a sentence.'),
    ('00000000-0000-4000-8300-000000090101', '00000000-0000-4000-8200-000000000901', 1, 'Flexbox', 'VIDEO',
     'https://media.lms.test/responsive-web-design/m1-l1.mp4', 12, TRUE, 'Arrange items in a row or column.',
     'Flexbox lays items out along one axis. Use it for the event card header: date on the left, title in the middle, a register button on the right.'),
    ('00000000-0000-4000-8300-000000090102', '00000000-0000-4000-8200-000000000901', 2, 'CSS Grid', 'ARTICLE',
     'https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/CSS_layout/Responsive_Design', 10, TRUE, 'Place event cards in a grid.',
     'Grid lays items out in rows and columns. grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)) fits as many cards per row as the screen allows.'),
    ('00000000-0000-4000-8300-000000090201', '00000000-0000-4000-8200-000000000902', 1, 'Responsive design on MDN', 'LINK',
     'https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/CSS_layout/Responsive_Design', NULL::int, TRUE, 'Official guide to responsive design.',
     'Start with the mobile layout, then add media queries for wider screens. Use relative units such as rem and percentages instead of fixed pixel widths.'),
    ('00000000-0000-4000-8300-000000090202', '00000000-0000-4000-8200-000000000902', 2, 'Breakpoints sheet', 'PDF',
     'https://files.lms.test/responsive-web-design/m2-l2.pdf', 15, FALSE, 'Printable reference of common breakpoints.',
     'Choose breakpoints where your content breaks, not for specific devices. Test at narrow, medium and wide widths and at 200 percent zoom.'),
    ('00000000-0000-4000-8300-000000090301', '00000000-0000-4000-8200-000000000903', 1, 'Responsive images', 'VIDEO',
     'https://media.lms.test/responsive-web-design/m3-l1.mp4', 18, TRUE, 'Serve the right image size.',
     'srcset and sizes let the browser choose an image that fits the screen, saving data on phones.'),
    ('00000000-0000-4000-8300-000000090302', '00000000-0000-4000-8200-000000000903', 2, 'Accessibility checks', 'ARTICLE',
     'https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/CSS_layout/Responsive_Design', 12, FALSE, 'Make sure everyone can use the page.',
     'Check colour contrast, give images alt text, and make sure every action works with a keyboard.'),
    ('00000000-0000-4000-8300-000000100101', '00000000-0000-4000-8200-000000001001', 1, 'Defining classes', 'VIDEO',
     'https://media.lms.test/object-oriented-python/m1-l1.mp4', 12, TRUE, 'Write the Vehicle class.',
     'A class bundles data and methods. __init__ sets a vehicle''s plate, type and daily rate, and a method computes the price of a reservation.'),
    ('00000000-0000-4000-8300-000000100102', '00000000-0000-4000-8200-000000001001', 2, 'Dataclasses', 'ARTICLE',
     'https://docs.python.org/3/tutorial/classes.html', 10, TRUE, 'Less boilerplate for data holders.',
     'The @dataclass decorator writes __init__, __repr__ and __eq__ for you, which suits simple records such as a Reservation.'),
    ('00000000-0000-4000-8300-000000100201', '00000000-0000-4000-8200-000000001002', 1, 'Classes in the Python tutorial', 'LINK',
     'https://docs.python.org/3/tutorial/classes.html', NULL::int, TRUE, 'Official guide to classes.',
     'A subclass such as Van can extend Vehicle and override the pricing method. Prefer composition when objects only use each other, such as a Reservation holding a Vehicle.'),
    ('00000000-0000-4000-8300-000000100202', '00000000-0000-4000-8200-000000001002', 2, 'OOP patterns sheet', 'PDF',
     'https://files.lms.test/object-oriented-python/m2-l2.pdf', 15, FALSE, 'Printable summary of common patterns.',
     'Use properties to validate attributes, class methods as alternative constructors, and abstract base classes to define a common interface.'),
    ('00000000-0000-4000-8300-000000100301', '00000000-0000-4000-8200-000000001003', 1, 'Modelling the workflow', 'VIDEO',
     'https://media.lms.test/object-oriented-python/m3-l1.mp4', 18, TRUE, 'Handle overlapping bookings.',
     'A reservation is valid only if no other reservation for the same vehicle overlaps its dates. Put that rule in one method and test it with touching and overlapping ranges.'),
    ('00000000-0000-4000-8300-000000100302', '00000000-0000-4000-8200-000000001003', 2, 'Custom exceptions', 'ARTICLE',
     'https://docs.python.org/3/tutorial/classes.html', 12, FALSE, 'Report booking problems clearly.',
     'Define VehicleUnavailableError so callers can catch booking conflicts separately from other errors.'),
    ('00000000-0000-4000-8300-000000110101', '00000000-0000-4000-8200-000000001101', 1, 'What machine learning does', 'VIDEO',
     'https://media.lms.test/intro-machine-learning/m1-l1.mp4', 12, TRUE, 'Learn patterns from examples.',
     'Supervised learning fits a model to examples with known answers. Here each past delivery has features such as distance and weather, and a label saying whether it was late.'),
    ('00000000-0000-4000-8300-000000110102', '00000000-0000-4000-8200-000000001101', 2, 'Preparing features', 'ARTICLE',
     'https://scikit-learn.org/stable/getting_started.html', 10, TRUE, 'Turn raw data into model input.',
     'Models need numbers. Encode categories such as carrier with one-hot encoding and scale numeric features so no single feature dominates.'),
    ('00000000-0000-4000-8300-000000110201', '00000000-0000-4000-8200-000000001102', 1, 'Getting started with scikit-learn', 'LINK',
     'https://scikit-learn.org/stable/getting_started.html', NULL::int, TRUE, 'Official introduction.',
     'Every scikit-learn estimator has fit and predict. Split the data into training and test sets with train_test_split so the model is judged on deliveries it has not seen.'),
    ('00000000-0000-4000-8300-000000110202', '00000000-0000-4000-8200-000000001102', 2, 'Model selection sheet', 'PDF',
     'https://files.lms.test/intro-machine-learning/m2-l2.pdf', 15, FALSE, 'Printable guide to choosing a model.',
     'Start with a simple baseline such as logistic regression, then try a random forest. Keep the simpler model unless the complex one is clearly better.'),
    ('00000000-0000-4000-8300-000000110301', '00000000-0000-4000-8200-000000001103', 1, 'Precision and recall', 'VIDEO',
     'https://media.lms.test/intro-machine-learning/m3-l1.mp4', 18, TRUE, 'Pick the right metric.',
     'Accuracy misleads when late deliveries are rare. Precision says how many predicted late deliveries were late; recall says how many late deliveries were caught.'),
    ('00000000-0000-4000-8300-000000110302', '00000000-0000-4000-8200-000000001103', 2, 'Avoiding leakage', 'ARTICLE',
     'https://scikit-learn.org/stable/getting_started.html', 12, FALSE, 'Keep the test honest.',
     'Never use information that would not be known at prediction time, such as the actual delivery time.'),
    ('00000000-0000-4000-8300-000000120101', '00000000-0000-4000-8200-000000001201', 1, 'Controllers and validation', 'VIDEO',
     'https://media.lms.test/advanced-spring-boot/m1-l1.mp4', 12, TRUE, 'Accept and validate requests.',
     'A @RestController maps HTTP requests to methods. Annotate request records with Bean Validation constraints and add @Valid so bad input returns 400 before any business code runs.'),
    ('00000000-0000-4000-8300-000000120102', '00000000-0000-4000-8200-000000001201', 2, 'Error responses', 'ARTICLE',
     'https://docs.spring.io/spring-boot/index.html', 10, TRUE, 'Return consistent errors.',
     'A @RestControllerAdvice turns exceptions into one error format with a code, a message and a request id.'),
    ('00000000-0000-4000-8300-000000120201', '00000000-0000-4000-8200-000000001202', 1, 'Spring Boot reference', 'LINK',
     'https://docs.spring.io/spring-boot/index.html', NULL::int, TRUE, 'Official documentation.',
     'Spring Data JPA repositories give CRUD methods for free. Use Flyway migrations for the schema and keep ddl-auto on validate.'),
    ('00000000-0000-4000-8300-000000120202', '00000000-0000-4000-8200-000000001202', 2, 'Transactions sheet', 'PDF',
     'https://files.lms.test/advanced-spring-boot/m2-l2.pdf', 15, FALSE, 'Printable guide to @Transactional.',
     'Put @Transactional on service methods that change several rows. Remember that a call from inside the same class bypasses the proxy and runs without a new transaction.'),
    ('00000000-0000-4000-8300-000000120301', '00000000-0000-4000-8200-000000001203', 1, 'Actuator and metrics', 'VIDEO',
     'https://media.lms.test/advanced-spring-boot/m3-l1.mp4', 18, TRUE, 'Expose health and metrics.',
     'Spring Boot Actuator adds /actuator/health and Micrometer metrics that Prometheus can scrape.'),
    ('00000000-0000-4000-8300-000000120302', '00000000-0000-4000-8200-000000001203', 2, 'Testing with Testcontainers', 'ARTICLE',
     'https://docs.spring.io/spring-boot/index.html', 12, FALSE, 'Test against a real database.',
     'Testcontainers starts a real PostgreSQL in Docker for integration tests, so tests see the same SQL behaviour as production.')
) AS v (id, module_id, position, title, lesson_type, resource_url, duration_minutes, required, description,
            body_text)
JOIN course_module m ON m.id = v.module_id::uuid
WHERE NOT EXISTS (SELECT 1 FROM lesson l
                   WHERE l.id = v.id::uuid
                      OR (l.module_id = v.module_id::uuid AND l.position = v.position AND l.is_active));

-- Enrolments, as enrolment-assessment-service would report them. learner1 matches P2's demo learner:
-- two courses in progress and one completed. Pending access is created by the live saga.
INSERT INTO course_enrolment (course_id, learner_id, status, enrolment_id, synced_at)
VALUES
    ('00000000-0000-4000-8100-000000000001', '00000000-0000-4000-8000-000000000008', 'CONFIRMED', '00000000-0000-4000-8500-000000000801', TIMESTAMPTZ '2026-09-10 09:00:00+00'),
    ('00000000-0000-4000-8100-000000000002', '00000000-0000-4000-8000-000000000008', 'CONFIRMED', '00000000-0000-4000-8500-000000000802', TIMESTAMPTZ '2026-09-10 09:00:00+00'),
    ('00000000-0000-4000-8100-000000000003', '00000000-0000-4000-8000-000000000008', 'COMPLETED', '00000000-0000-4000-8500-000000000803', TIMESTAMPTZ '2026-09-10 09:00:00+00'),
    ('00000000-0000-4000-8100-000000000001', '00000000-0000-4000-8000-000000000009', 'CONFIRMED', '00000000-0000-4000-8500-000000000901', TIMESTAMPTZ '2026-09-10 09:00:00+00'),
    ('00000000-0000-4000-8100-000000000004', '00000000-0000-4000-8000-000000000009', 'CONFIRMED', '00000000-0000-4000-8500-000000000904', TIMESTAMPTZ '2026-09-10 09:00:00+00'),
    ('00000000-0000-4000-8100-000000000005', '00000000-0000-4000-8000-000000000010', 'CONFIRMED', '00000000-0000-4000-8500-000000001005', TIMESTAMPTZ '2026-09-10 09:00:00+00'),
    ('00000000-0000-4000-8100-000000000006', '00000000-0000-4000-8000-000000000010', 'CONFIRMED', '00000000-0000-4000-8500-000000001006', TIMESTAMPTZ '2026-09-10 09:00:00+00')
ON CONFLICT (course_id, learner_id) DO NOTHING;

-- Retire the old synthetic pending projection on existing demo databases.
-- The live enrolment saga owns all real pending requests.
DELETE FROM course_enrolment
WHERE enrolment_id = '00000000-0000-4000-8500-000000001101'
  AND course_id = '00000000-0000-4000-8100-000000000001'
  AND learner_id = '00000000-0000-4000-8000-000000000011'
  AND status = 'PENDING'
  AND synced_at = TIMESTAMPTZ '2026-09-10 09:00:00+00';

-- Progress, so the progress screens show real numbers.
INSERT INTO lesson_progress (id, learner_id, lesson_id, status, completed_at)
SELECT v.id::uuid, v.learner_id::uuid, v.lesson_id::uuid, v.status, v.completed_at
FROM (VALUES
    ('00000000-0000-4000-8400-000008030101', '00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8300-000000030101', 'COMPLETED', TIMESTAMPTZ '2026-09-12 10:00:00+00'),
    ('00000000-0000-4000-8400-000008030102', '00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8300-000000030102', 'COMPLETED', TIMESTAMPTZ '2026-09-12 11:00:00+00'),
    ('00000000-0000-4000-8400-000008030201', '00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8300-000000030201', 'COMPLETED', TIMESTAMPTZ '2026-09-12 12:00:00+00'),
    ('00000000-0000-4000-8400-000008030301', '00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8300-000000030301', 'COMPLETED', TIMESTAMPTZ '2026-09-12 13:00:00+00'),
    ('00000000-0000-4000-8400-000008010101', '00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8300-000000010101', 'COMPLETED', TIMESTAMPTZ '2026-09-13 10:00:00+00'),
    ('00000000-0000-4000-8400-000008010102', '00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8300-000000010102', 'COMPLETED', TIMESTAMPTZ '2026-09-13 11:00:00+00'),
    ('00000000-0000-4000-8400-000008010201', '00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8300-000000010201', 'IN_PROGRESS', NULL::timestamptz),
    ('00000000-0000-4000-8400-000008020101', '00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8300-000000020101', 'COMPLETED', TIMESTAMPTZ '2026-09-13 13:00:00+00'),
    ('00000000-0000-4000-8400-000009010101', '00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8300-000000010101', 'COMPLETED', TIMESTAMPTZ '2026-09-14 10:00:00+00'),
    ('00000000-0000-4000-8400-000009040101', '00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8300-000000040101', 'IN_PROGRESS', NULL::timestamptz),
    ('00000000-0000-4000-8400-000010050101', '00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8300-000000050101', 'COMPLETED', TIMESTAMPTZ '2026-09-14 12:00:00+00'),
    ('00000000-0000-4000-8400-000010050102', '00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8300-000000050102', 'COMPLETED', TIMESTAMPTZ '2026-09-14 13:00:00+00')
) AS v (id, learner_id, lesson_id, status, completed_at)
JOIN lesson l ON l.id = v.lesson_id::uuid
ON CONFLICT DO NOTHING;
