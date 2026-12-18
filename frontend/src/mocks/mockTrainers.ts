export type Trainer = {
  id: number;
  name: string;
  email: string;
};

export const mockTrainers: Trainer[] = [
  {
    id: 1,
    name: 'Alex Johnson',
    email: 'alex@example.com',
  },
  {
    id: 2,
    name: 'Sarah Lee',
    email: 'sarah@example.com',
  },
  {
    id: 3,
    name: 'Michael Brown',
    email: 'michael@example.com',
  },
];

// Temporary signed-in user for frontend testing
