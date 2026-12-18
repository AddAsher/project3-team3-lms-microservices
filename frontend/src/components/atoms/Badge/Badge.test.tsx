import { render, screen } from '@testing-library/react';
import { Badge } from './Badge';

describe('Badge', () => {
  test('renders its text with the gray variant by default', () => {
    render(<Badge>Draft</Badge>);
    expect(screen.getByText('Draft')).toHaveClass('rounded-full', 'bg-gray-100');
  });

  test.each([
    ['primary', 'bg-primary-100'],
    ['green', 'bg-green-100'],
    ['amber', 'bg-amber-100'],
    ['yellow', 'bg-amber-100'],
    ['red', 'bg-red-100'],
    ['sky', 'bg-sky-100'],
    ['blue', 'bg-blue-100'],
    ['purple', 'bg-purple-100'],
  ] as const)('applies the %s variant', (variant, expected) => {
    render(
      <Badge variant={variant} className="ml-2">
        Status
      </Badge>,
    );
    expect(screen.getByText('Status')).toHaveClass(expected, 'ml-2');
  });
});
