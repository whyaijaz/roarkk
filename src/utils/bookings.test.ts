import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCrewDispatchLoad, sortBookingsForQueue } from './bookings';
import type { BookingRecord, TeamMember } from '../types/roark';

const BASE_BOOKINGS: BookingRecord[] = [
  {
    id: 'past-completed',
    homeownerName: 'Past Audit',
    address: '100 Old Rd',
    city: 'Plano, TX',
    date: '2026-12-04',
    timeSlot: '10:00 AM - 11:00 AM',
    inspectorName: 'Derek Cole',
    inspectionType: 'Hail Claim Audit',
    estimatedValue: 40000,
    status: 'Completed',
    notes: '',
  },
  {
    id: 'future-confirmed',
    homeownerName: 'Future Lead',
    address: '200 Next Ln',
    city: 'Frisco, TX',
    date: '2026-12-16',
    timeSlot: '9:30 AM - 10:30 AM',
    inspectorName: 'Mateo Alvarez',
    inspectionType: 'Drone + Physical',
    estimatedValue: 32000,
    status: 'Confirmed',
    notes: '',
  },
  {
    id: 'today-confirmed',
    homeownerName: 'Today Confirmed',
    address: '300 Preston Dr',
    city: 'Plano, TX',
    date: '2026-12-12',
    timeSlot: '2:00 PM - 3:00 PM',
    inspectorName: 'Derek Cole',
    inspectionType: 'Hail Claim Audit',
    estimatedValue: 25000,
    status: 'Confirmed',
    notes: '',
  },
  {
    id: 'today-enroute',
    homeownerName: 'Today En Route',
    address: '400 Custer Rd',
    city: 'Allen, TX',
    date: '2026-12-12',
    timeSlot: '3:30 PM - 4:30 PM',
    inspectorName: 'Derek Cole',
    inspectionType: 'Drone + Physical',
    estimatedValue: 33400,
    status: 'En Route',
    notes: '',
  },
];

test('sortBookingsForQueue priority mode surfaces today active dispatches first', () => {
  const ordered = sortBookingsForQueue(BASE_BOOKINGS, 'priority', '2026-12-12');
  assert.deepEqual(
    ordered.map((b) => b.id),
    ['today-enroute', 'today-confirmed', 'future-confirmed', 'past-completed'],
  );
});

test('sortBookingsForQueue supports value_desc and soonest modes', () => {
  const byValue = sortBookingsForQueue(BASE_BOOKINGS, 'value_desc', '2026-12-12');
  assert.equal(byValue[0].id, 'past-completed');

  const soonest = sortBookingsForQueue(BASE_BOOKINGS, 'soonest', '2026-12-12');
  assert.equal(soonest[0].id, 'past-completed');
  assert.equal(soonest[soonest.length - 1].id, 'future-confirmed');
});

test('computeCrewDispatchLoad calculates open counts, values, and relative load percentages', () => {
  const team: TeamMember[] = [
    {
      id: 'tm-1',
      name: 'Derek Cole',
      email: 'derek@roark.ai',
      role: 'Inspection',
      territory: 'North DFW',
      activeJobs: 3,
      closeRate: 71,
      status: 'In Field',
    },
    {
      id: 'tm-2',
      name: 'Mateo Alvarez',
      email: 'mateo@roark.ai',
      role: 'Inspection',
      territory: 'Central DFW',
      activeJobs: 1,
      closeRate: 68,
      status: 'Active',
    },
  ];

  const stats = computeCrewDispatchLoad(BASE_BOOKINGS, team);
  assert.equal(stats[0].totalCount, 3);
  assert.equal(stats[0].openCount, 2);
  assert.equal(stats[0].totalValue, 98400);
  assert.equal(stats[0].loadPct, 100);
  assert.equal(stats[1].totalCount, 1);
  assert.equal(stats[1].loadPct, 33);
});
