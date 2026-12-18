import { render, screen } from '@testing-library/react';
import { ErrorReference } from './ErrorReference';

describe('ErrorReference', () => {
  test('shows the trace ID as a small reference line', () => {
    render(<ErrorReference traceId="632f459f-dd37" />);
    expect(screen.getByText('Reference:')).toHaveClass('text-xs');
    expect(screen.getByText('632f459f-dd37')).toBeInTheDocument();
  });

  test('renders nothing without a trace ID', () => {
    const { container } = render(<ErrorReference />);
    expect(container).toBeEmptyDOMElement();
  });
});
