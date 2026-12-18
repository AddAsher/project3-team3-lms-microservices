import { render, screen } from '@testing-library/react';
import { RoleBadge } from './RoleBadge';

describe('RoleBadge', () => {
  test.each([
    ['ADMIN', 'bg-purple-100'],
    ['TRAINER', 'bg-blue-100'],
    ['LEARNER', 'bg-green-100'],
  ] as const)('shows %s in its role colour', (role, expected) => {
    render(<RoleBadge role={role} className="ml-1" />);
    expect(screen.getByText(role)).toHaveClass(expected, 'ml-1');
  });
});
