// What the admin is asked before an account is deleted (revision plan 3.6).
// deletePlan() turns the answer of GET /api/admin/users/:id/delete-check into the
// confirmations to show, in order, and the body to send with DELETE. The server
// checks the confirmations again, so this only decides what the admin sees.

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function deletePlan({ role, classRecords, students }, name) {
  if (role === 'adviser' && classRecords > 0) {
    return {
      steps: [
        {
          title: `Delete ${name}?`,
          message:
            'Do you want to delete this adviser even if they have a class record? ' +
            'Deactivate keeps all the data and only stops them from signing in.',
          yesLabel: 'Continue',
          danger: false,
        },
        {
          title: `Delete ${name} and their class data?`,
          message: `This will also delete ${plural(classRecords, 'class record')} and ${plural(students, 'student')}, with all their scores and follow-up notes. This cannot be undone.`,
          yesLabel: 'Delete adviser and data',
          danger: true,
        },
      ],
      body: { confirm: true, confirmClassRecords: true },
    };
  }

  const questions = {
    adviser: ['Do you want to delete this adviser? Confirm.', 'Delete adviser'],
    student: [
      "Do you want to delete this student? Confirm. Only the login is deleted: the student stays on the adviser's class list.",
      'Delete student',
    ],
    admin: ['Do you want to delete this administrator? Confirm.', 'Delete administrator'],
  };
  const [message, yesLabel] = questions[role] ?? questions.admin;
  return {
    steps: [{ title: `Delete ${name}?`, message, yesLabel, danger: true }],
    body: { confirm: true },
  };
}
