import { render, screen } from '@testing-library/react';
import { PlaceholderPage } from './PlaceholderPage';

test('renders a heading and the owning module', () => {
  render(<PlaceholderPage title="Courses" owner="M2" />);
  expect(screen.getByRole('heading', { level: 1, name: 'Courses' })).toBeInTheDocument();
  expect(screen.getByText('Owned by M2 — replace this placeholder.')).toBeInTheDocument();
});
