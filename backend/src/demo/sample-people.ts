/** Invented. The domain is reserved, so mail to it can never arrive. */
export const DEMO_DOMAIN = 'demo.invalid';
export const VISITOR_DOMAIN = `visitor.${DEMO_DOMAIN}`;
export const SAMPLE_DOMAIN = `sample.${DEMO_DOMAIN}`;

/** Payments are simulated, so nothing is ever sent to this number. */
export const NO_PHONE = '0700000000';

const FIRST_NAMES = [
  'Robin',
  'Alex',
  'Maya',
  'Theo',
  'Nora',
  'Sam',
  'Iris',
  'Leo',
  'Ada',
  'Noah',
];
const LAST_NAMES = [
  'Vale',
  'Marsh',
  'Finch',
  'Rowe',
  'Lake',
  'Birch',
  'Stone',
  'Hale',
];

export const sampleName = (index: number) =>
  `${FIRST_NAMES[index % FIRST_NAMES.length]} ${LAST_NAMES[(index * 3 + Math.floor(index / 10)) % LAST_NAMES.length]}`;

export const SAMPLE_STUDENTS = Array.from({ length: 40 }, (_, index) => ({
  email: `student-${index + 1}@${SAMPLE_DOMAIN}`,
  fullName: sampleName(index),
  studentNumber: `S-${String(index + 1).padStart(4, '0')}`,
}));

export const STAFF = {
  cashier: { role: 'Cashier', fullName: 'Casey Holt', stationNumber: 'Till 1' },
  kitchen: { role: 'KitchenStaff', fullName: 'Jules Park' },
  counter: { role: 'ServingStaff', fullName: 'Remy Cole' },
  admin: { role: 'Admin', fullName: 'Quinn Ward', department: 'Cafeteria' },
} as const;

export type StaffName = keyof typeof STAFF;

export const staffEmail = (name: StaffName) => `${name}@staff.${DEMO_DOMAIN}`;
