import { render, screen } from '@testing-library/react';
import { Card } from './Card';

describe('Card', () => {
  test('renders its children', () => {
    render(<Card>Body text</Card>);
    expect(screen.getByText('Body text')).toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  test('renders an optional title as a heading and uses the card theme tokens', () => {
    render(
      <Card title="Profile" className="max-w-md" data-testid="card">
        Body
      </Card>,
    );
    expect(screen.getByRole('heading', { name: 'Profile' })).toBeInTheDocument();
    expect(screen.getByTestId('card')).toHaveClass(
      'max-w-md',
      'bg-surface',
      'rounded-card',
      'shadow-card',
    );
  });
});
