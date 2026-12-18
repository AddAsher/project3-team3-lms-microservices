import { render, screen } from '@testing-library/react';
import { Alert } from './Alert';

describe('Alert', () => {
  test('renders with role="alert" and the info variant by default', () => {
    render(<Alert>Heads up</Alert>);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Heads up');
    expect(alert).toHaveClass('bg-sky-50');
  });

  test.each([
    ['success', 'bg-green-50'],
    ['warning', 'bg-amber-50'],
    ['error', 'bg-red-50'],
  ] as const)('applies the %s variant', (variant, expected) => {
    render(
      <Alert variant={variant} className="mt-2">
        Message
      </Alert>,
    );
    expect(screen.getByRole('alert')).toHaveClass(expected, 'mt-2');
  });
});
