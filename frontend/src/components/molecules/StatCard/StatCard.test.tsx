import { render, screen } from '@testing-library/react';
import { Users } from 'lucide-react';
import { StatCard } from './StatCard';

describe('StatCard', () => {
  test('shows the label, value and a decorative icon in a primary circle by default', () => {
    render(<StatCard icon={Users} label="Total users" value={27} />);
    expect(screen.getByText('Total users')).toBeInTheDocument();
    expect(screen.getByText('27')).toBeInTheDocument();
    const circle = screen.getByTestId('stat-card-icon');
    expect(circle).toHaveClass('bg-primary-100', 'text-primary-600');
    expect(circle.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  test('shows optional sub-text', () => {
    render(<StatCard icon={Users} label="Active" value={25} subText="2 inactive" />);
    expect(screen.getByText('2 inactive')).toBeInTheDocument();
  });

  test('omits sub-text when not given', () => {
    const { container } = render(<StatCard icon={Users} label="Active" value={25} />);
    expect(container.querySelectorAll('p')).toHaveLength(2);
  });

  test.each([
    ['green', 'bg-green-100'],
    ['amber', 'bg-amber-100'],
    ['sky', 'bg-sky-100'],
  ] as const)('applies the %s tone', (tone, expected) => {
    render(<StatCard icon={Users} label="L" value={1} tone={tone} className="h-full" />);
    expect(screen.getByTestId('stat-card-icon')).toHaveClass(expected);
  });
});
