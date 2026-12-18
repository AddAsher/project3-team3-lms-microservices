import { render, screen } from '@testing-library/react';
import { EnrolmentRequired } from './EnrolmentRequired';

describe('EnrolmentRequired', () => {
  test('tells the learner they need to enrol', () => {
    render(<EnrolmentRequired />);
    expect(screen.getByRole('heading', { name: 'Enrolment required' })).toBeInTheDocument();
    expect(
      screen.getByText('You need to enrol in this course to see its lessons.'),
    ).toBeInTheDocument();
  });
});
