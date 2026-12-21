// Module definitions. Each module gets a table (m_<name>), REST endpoints (/api/m/<name>) and a generic web + app screen.
// manage = roles that can see/edit/delete everything. view: 'all' | 'own' | 'manage'. create: 'all' (default: only managers).
// ownerField = the employee column that "owns" a row (non-managers only see/edit their own rows). ownerEdit = fields the owner may edit.
// manageOnly = only managers can set (non-managers get the default). ownerSet = auto-filled with the logged-in employee for non-managers.
const HR = ['admin', 'hr'], MGR = ['admin', 'hr', 'manager'];
const f = (k, l, t, o = {}) => ({ k, l, t, ...o });
module.exports = {
  departments: { title: 'Departments', manage: HR, view: 'all', fields: [f('name', 'Department name', 'text', { req: 1 }), f('head_id', 'Head of department', 'ref', { ref: 'employees' })] },
  shifts: { title: 'Shifts', manage: HR, view: 'all', fields: [f('name', 'Shift name', 'text', { req: 1 }),
    f('shift_type', 'Type', 'select', { options: ['Day', 'Night', 'Rotational'], default: 'Day' }), f('start_time', 'Start time', 'time', { req: 1 }), f('end_time', 'End time', 'time', { req: 1 })] },
  jobs: { title: 'Job Postings', manage: HR, view: 'all', fields: [f('title', 'Job title', 'text', { req: 1 }), f('department', 'Department', 'text'),
    f('openings', 'Openings', 'number'), f('location', 'Location', 'text'), f('description', 'Description', 'textarea'),
    f('status', 'Status', 'select', { options: ['Open', 'Closed'], default: 'Open' })] },
  announcements: { title: 'Announcements', manage: HR, view: 'all', order: 'm.pinned DESC, m.id DESC', fields: [f('title', 'Title', 'text', { req: 1 }),
    f('body', 'Message', 'textarea', { req: 1 }), f('pinned', 'Pin to top', 'bool')] },
  // Expense flow: employee submits (a supporting bill is compulsory) -> reporting manager approves -> HR/admin approves -> HR marks paid.
  // 'system' fields are only changed by the approval buttons, never typed in.
  expenses: { title: 'Expenses', manage: HR, view: 'own', team: true, flow: 'expense', create: 'all', ownerField: 'employee_id', fields: [
    f('employee_id', 'Employee', 'ref', { ref: 'employees', ownerSet: 1, req: 1 }), f('category', 'Category', 'select', { options: ['Travel', 'Food', 'Accommodation', 'Fuel', 'Other'], req: 1 }),
    f('amount', 'Amount (Rs.)', 'number', { req: 1 }), f('expense_date', 'Expense date', 'date', { req: 1 }), f('description', 'Details', 'textarea'),
    f('document', 'Supporting document (bill / receipt)', 'file', { req: 1 }),
    f('status', 'Status', 'select', { options: ['Pending manager', 'Pending HR', 'Approved', 'Rejected', 'Paid'], default: 'Pending manager', manageOnly: 1, system: 1 }),
    f('manager_remarks', 'Manager remarks', 'text', { manageOnly: 1, system: 1 }), f('remarks', 'HR remarks', 'text', { manageOnly: 1, system: 1 })] },
  helpdesk: { title: 'Helpdesk', manage: HR, view: 'own', create: 'all', ownerField: 'employee_id', fields: [
    f('employee_id', 'Employee', 'ref', { ref: 'employees', ownerSet: 1, req: 1 }), f('subject', 'Subject', 'text', { req: 1 }),
    f('category', 'Category', 'select', { options: ['Salary', 'Attendance', 'Leave', 'IT', 'Other'], default: 'Other' }), f('description', 'Describe your issue / query', 'textarea', { req: 1 }),
    f('status', 'Status', 'select', { options: ['Open', 'In progress', 'Resolved'], default: 'Open', manageOnly: 1 }), f('response', 'HR response', 'textarea', { manageOnly: 1 })] },
  candidates: { title: 'Candidates', manage: HR, view: 'manage', actions: [{ label: 'Convert to employee', path: '/convert', whenField: 'stage', whenValue: 'Selected' }], fields: [
    f('name', 'Candidate name', 'text', { req: 1 }), f('email', 'Email', 'text'), f('phone', 'Phone', 'text'), f('job_id', 'Applied for', 'ref', { ref: 'jobs' }),
    f('stage', 'Stage', 'select', { options: ['Applied', 'Shortlisted', 'Interview scheduled', 'Selected', 'Rejected', 'Joined'], default: 'Applied' }),
    f('interview_at', 'Interview', 'datetime'), f('expected_salary', 'Expected salary', 'number'), f('resume_link', 'Resume link', 'text'), f('feedback', 'Interview feedback', 'textarea')] },
  checklists: { title: 'Onboarding / Offboarding', manage: HR, view: 'own', create: 'all', ownerField: 'employee_id',
    ownerEdit: ['done', 'aadhaar_no', 'aadhaar_doc', 'pan_no', 'pan_doc', 'last_company', 'last_company_doc', 'payslip_1', 'payslip_2', 'payslip_3', 'pct_10', 'marksheet_10', 'pct_12', 'marksheet_12', 'graduation_pct', 'graduation_doc', 'pg_pct', 'post_graduation_doc'],
    fields: [
      f('employee_id', 'Employee', 'ref', { ref: 'employees', ownerSet: 1, req: 1 }),
      f('checklist_type', 'Type', 'select', { options: ['Onboarding', 'Offboarding'], default: 'Onboarding', req: 1 }),
      f('item', 'Item (e.g. Onboarding documents, Asset recovery)', 'text', { default: 'Onboarding documents', req: 1 }),
      f('due_date', 'Due date', 'date'), f('done', 'Done', 'bool'),
      f('aadhaar_no', 'Aadhaar number', 'text'), f('aadhaar_doc', 'Aadhaar card', 'file'),
      f('pan_no', 'PAN number', 'text'), f('pan_doc', 'PAN card', 'file'),
      f('last_company', 'Last company name', 'text'), f('last_company_doc', 'Last company letter', 'file'),
      f('payslip_1', 'Last 3 months payslip 1', 'file'), f('payslip_2', 'Last 3 months payslip 2', 'file'), f('payslip_3', 'Last 3 months payslip 3', 'file'),
      f('pct_10', '10th percentage / CGPA', 'text'), f('marksheet_10', '10th marksheet', 'file'),
      f('pct_12', '12th percentage / CGPA', 'text'), f('marksheet_12', '12th marksheet', 'file'),
      f('graduation_pct', 'Graduation percentage / CGPA', 'text'), f('graduation_doc', 'Graduation certificate', 'file'),
      f('pg_pct', 'Post graduation percentage / CGPA', 'text'), f('post_graduation_doc', 'Post graduation certificate', 'file')] },
  resignations: { title: 'Resignations', manage: HR, view: 'own', create: 'all', ownerField: 'employee_id', fields: [
    f('employee_id', 'Employee', 'ref', { ref: 'employees', ownerSet: 1, req: 1 }), f('reason', 'Reason', 'textarea', { req: 1 }), f('last_working_day', 'Last working day', 'date', { req: 1 }),
    f('status', 'Status', 'select', { options: ['Pending', 'Accepted', 'Rejected'], default: 'Pending', manageOnly: 1 }), f('exit_interview', 'Exit interview notes', 'textarea', { manageOnly: 1 })] },
  adjustments: { title: 'Payroll: Bonus / Overtime / Deductions', manage: HR, view: 'manage', fields: [f('employee_id', 'Employee', 'ref', { ref: 'employees', req: 1 }),
    f('month', 'Month (YYYY-MM)', 'text', { req: 1 }), f('adj_type', 'Type', 'select', { options: ['Bonus', 'Incentive', 'Overtime', 'Deduction'], req: 1 }),
    f('amount', 'Amount (Rs.)', 'number', { req: 1 }), f('note', 'Note', 'text')] },
};
