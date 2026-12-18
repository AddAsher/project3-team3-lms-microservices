// type shows what Course object looks like
export type Course = {
  id: number;
  title: string;
  category: string;
  trainer: string;
  summary: string;
  description: string;
  objectives: string;
  prerequisites: string;
  status: string;
};

// mockCourses is an array of Course objects that can be used for testing or development purposes
export const mockCourses: Course[] = [
  {
    id: 1,
    title: 'Java Fundamentals',
    category: 'Programming',
    trainer: 'Alex Johnson',
    summary: 'Build a Java inventory tracker for a small shop.',
    description:
      'Model products and stock adjustments, then create a command-line workflow that checks quantities before recording changes.',
    objectives:
      'Define Java classes and constructors. Use collections to store products. Test low-stock and invalid-input cases.',
    prerequisites: 'No prior experience required. Install a JDK and Java IDE.',
    status: 'PUBLISHED',
  },
  {
    id: 2,
    title: 'React Development',
    category: 'Web Development',
    trainer: 'Sarah Lee',
    summary: 'Build a searchable dashboard for support tickets.',
    description:
      'Create a help-desk queue using React. Add status filters and provide feedback when a search returns no results.',
    objectives:
      'Split the interface into components. Pass data through props. Manage filter state and render results.',
    prerequisites: 'Basic JavaScript, HTML, and CSS.',
    status: 'PUBLISHED',
  },
  {
    id: 3,
    title: 'Database Essentials',
    category: 'Database',
    trainer: 'Michael Brown',
    summary: 'Design a database for a neighborhood library.',
    description:
      'Model books, members, and loans. Apply relational constraints and write queries that produce an overdue loans report.',
    objectives:
      'Define primary and foreign keys. Protect records with constraints. Query related tables.',
    prerequisites: 'Basic spreadsheet familiarity and access to a SQL client.',
    status: 'PUBLISHED',
  },
  {
    id: 5,
    title: 'Python for Data Analysis',
    category: 'Data Science',
    trainer: 'Priya Patel',
    summary: 'Turn a retail CSV export into a weekly sales summary.',
    description:
      'Use pandas to clean a sales export, reconcile missing values, and summarize weekly revenue by store.',
    objectives:
      'Load and inspect a CSV. Normalize dates and missing values. Group and export validated results.',
    prerequisites: 'Basic Python and familiarity with spreadsheets.',
    status: 'PUBLISHED',
  },
  {
    id: 6,
    title: 'Cloud Foundations',
    category: 'Cloud Computing',
    trainer: 'Jordan Smith',
    summary: 'Design a cloud deployment for an appointment booking service.',
    description:
      'Compare compute and storage options and draft a deployment plan with cost, availability, and recovery trade-offs.',
    objectives:
      'Select compute and storage. Sketch network boundaries. Identify cost drivers and recovery needs.',
    prerequisites: 'Basic networking and web application concepts.',
    status: 'PUBLISHED',
  },
  {
    id: 7,
    title: 'Cybersecurity Basics',
    category: 'Cybersecurity',
    trainer: 'Taylor Morgan',
    summary: 'Build a security checklist for onboarding a new team.',
    description:
      'Review a fictional company account policy. Plan multifactor authentication, backups, and incident escalation.',
    objectives:
      'Identify sensitive data. Apply least privilege. Draft an account and data protection checklist.',
    prerequisites: 'No prior cybersecurity experience required.',
    status: 'PUBLISHED',
  },
  {
    id: 8,
    title: 'TypeScript Essentials',
    category: 'Web Development',
    trainer: 'Sarah Lee',
    summary: 'Add type safety to a frontend expense tracker.',
    description:
      'Convert a JavaScript expense tracker to TypeScript and model transaction categories and API response data.',
    objectives: 'Define interfaces and unions. Narrow unknown inputs. Type a reusable data helper.',
    prerequisites: 'JavaScript fundamentals and familiarity with npm.',
    status: 'PUBLISHED',
  },
  {
    id: 9,
    title: 'SQL Query Workshop',
    category: 'Database',
    trainer: 'Michael Brown',
    summary: 'Answer business questions using order data and SQL.',
    description:
      'Analyze a sample order database, compare join results, and reconcile customer spending totals against source records.',
    objectives:
      'Choose joins. Calculate grouped metrics. Detect double counting and verify report totals.',
    prerequisites: 'Database Essentials or equivalent SQL experience.',
    status: 'PUBLISHED',
  },
  {
    id: 10,
    title: 'Responsive Web Design',
    category: 'Web Development',
    trainer: 'Maya Chen',
    summary: 'Build a responsive events page for a community organization.',
    description:
      'Create an events listing that works on phones and desktops. Check keyboard navigation and text readability.',
    objectives:
      'Design mobile-first layouts. Use CSS Grid and Flexbox. Verify keyboard navigation.',
    prerequisites: 'Basic HTML and CSS.',
    status: 'PUBLISHED',
  },
  {
    id: 11,
    title: 'Object-Oriented Python',
    category: 'Programming',
    trainer: 'Priya Patel',
    summary: 'Model a vehicle reservation workflow in Python.',
    description:
      'Build a reservation system for a shared fleet. Model vehicles and bookings and handle conflicting reservations.',
    objectives:
      'Model objects with classes. Separate booking rules from state. Test overlapping reservations.',
    prerequisites: 'Python functions, lists, and dictionaries.',
    status: 'PUBLISHED',
  },
  {
    id: 12,
    title: 'Introduction to Machine Learning',
    category: 'Data Science',
    trainer: 'Jordan Smith',
    summary: 'Train and evaluate a model that predicts late deliveries.',
    description:
      'Use a sample shipment dataset to build a baseline classifier and review how class imbalance affects the results.',
    objectives:
      'Prepare a train-test split. Compare classifier metrics. Explain limitations with a confusion matrix.',
    prerequisites: 'Basic statistics, Python, and familiarity with pandas.',
    status: 'PUBLISHED',
  },
  {
    id: 4,
    title: 'Advanced Spring Boot',
    category: 'Programming',
    trainer: 'Alex Johnson',
    summary: 'Build a Spring Boot API for service requests.',
    description:
      'Implement a service request API with persistence, validation, and consistent error responses. Verify the lifecycle with integration tests.',
    objectives:
      'Design REST endpoints. Persist records using Spring Data. Test validation and lifecycle transitions.',
    prerequisites: 'Java fundamentals and experience building a basic REST API.',
    status: 'DRAFT',
  },
];
