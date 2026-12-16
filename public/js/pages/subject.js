// The subject line under a page heading, so every screen says which subject its
// results are for. The page needs an element with the id "subject-line".

export function showSubject(subject, { none = '' } = {}) {
  document.getElementById('subject-line').textContent = subject
    ? `Subject: ${subject.code} ${subject.name}`
    : none;
}
