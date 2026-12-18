import { render, screen } from '@testing-library/react';
import { Label } from './Label';

describe('Label', () => {
  test('labels its control via htmlFor', () => {
    render(
      <>
        <Label htmlFor="email">Email</Label>
        <input id="email" />
      </>,
    );
    expect(screen.getByLabelText('Email')).toHaveAttribute('id', 'email');
  });

  test('shows no asterisk by default', () => {
    render(<Label>Email</Label>);
    expect(screen.queryByText('*')).not.toBeInTheDocument();
  });

  test('shows a decorative asterisk when required', () => {
    render(
      <>
        <Label htmlFor="email" required className="mb-1">
          Email
        </Label>
        <input id="email" />
      </>,
    );
    expect(screen.getByText('*')).toHaveAttribute('aria-hidden', 'true');
    // The asterisk is aria-hidden, so the accessible name stays 'Email'.
    expect(screen.getByRole('textbox', { name: 'Email' })).toBeInTheDocument();
  });
});
