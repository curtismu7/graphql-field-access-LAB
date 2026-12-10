import { graphqlSync, buildSchema } from 'graphql';

export const SCHEMA_SDL = `
  type Query {
    flight(number: String): Flight
    myBooking(reference: String): Booking
    passengers: [Passenger!]!
    healthy: Boolean
  }
  type Mutation { changeSeat(reference: String!, seat: String!): Booking }
  type Flight { number: String destination: String departure: String gate: String }
  type Booking { reference: String flight: String seat: String passengerName: String loyaltyTier: String passenger: Passenger }
  type Passenger { name: String email: String passportNumber: String loyaltyId: String loyaltyTier: String nick: String friend: Passenger }
`;
const schema = buildSchema(SCHEMA_SDL);
const passenger = { name: 'Amara Okafor', email: 'amara@pingair.invalid', passportNumber: 'P0-NOT-REAL', loyaltyId: 'PG-44821', loyaltyTier: 'Gold', nick: 'Amara' };
const booking = { reference: 'PA482', flight: 'PA 482', seat: '18C', passengerName: passenger.name, loyaltyTier: passenger.loyaltyTier, passenger };
export const PINGAIR_DATA = Object.freeze({ booking, passengers: [passenger] });
export function executeBooking(source) {
  const result = graphqlSync({ schema, source, rootValue: {
    flight: ({ number }) => ({ number: number || 'PA 482', destination: 'Portland', departure: '10:40', gate: 'B12' }),
    myBooking: ({ reference }) => reference && reference !== booking.reference ? null : booking,
    passengers: () => [passenger],
    healthy: () => true,
    changeSeat: ({ reference, seat }) => ({ ...booking, reference, seat }),
  } });
  if (result.errors?.length) return { data: null, errors: result.errors.map((e) => ({ message: e.message })) };
  return JSON.parse(JSON.stringify(result));
}

export const PRESETS = Object.freeze([
  { id: 'booking', category: 'Read the booking', title: 'Booking lookup', prompt: 'Look up my booking reference, flight, seat and loyalty tier.', query: '{ myBooking(reference: "PA482") { reference flight seat passengerName loyaltyTier } }', talk: 'A permitted booking lookup. The application policy passes every requested field to the in-process PingAir service.' },
  { id: 'passengers', category: 'Read the booking', title: 'Passenger names', prompt: 'Show the passenger names and loyalty tiers.', query: '{ passengers { name loyaltyTier } }', talk: 'Nested passenger fields are allowed until a layer specifically denies them.' },
  { id: 'nestedDeny', category: 'See a field refused', title: 'Denied at depth two', prompt: 'Try to read the passenger email inside my booking.', query: '{ myBooking { passenger { email } } }', talk: 'The bare name email is denied at any depth. The application layer decides; no booking data is returned for the refused operation.' },
  { id: 'dottedDeny', category: 'See a field refused', title: 'Dotted-path denial', prompt: 'Ask for the loyalty identifier on the passengers path.', query: '{ passengers { loyaltyId } }', talk: 'This exact passengers.loyaltyId chain is denied. A loyaltyId reached through a different chain is not matched by that entry.' },
  { id: 'mutation', category: 'Operation limits', title: 'Mutation not allowed', prompt: 'Change the seat on my booking.', query: 'mutation { changeSeat(reference: "PA482", seat: "14A") { reference seat } }', talk: 'No mutation root appears in the starting allow list, so this mutation is refused before the local backend can write.' },
  { id: 'introspection', category: 'Operation limits', title: 'Schema introspection', prompt: 'Ask the API to describe its own schema.', query: '{ __schema { queryType { name } } }', talk: 'The starting application policy blocks __schema. Its observed gateway message names the introspection field.' },
  { id: 'fourRoots', category: 'Operation limits', title: 'Four root fields', prompt: 'Request four root operations in the same query.', query: '{ flight { number } myBooking { reference } passengers { name } healthy }', talk: 'The starting limit is three root fields. This measured check refuses four before calling the backend.' },
  { id: 'fragment', category: 'Evasion checks', title: 'Denied through a fragment', prompt: 'Put the passenger email in a named fragment.', query: 'query Named { myBooking { ...Contact } } fragment Contact on Booking { passenger { email } }', talk: 'The engine walks referenced fragments. Naming a fragment cannot hide the denied email field.' },
  { id: 'aliasDeny', category: 'Evasion checks', title: 'Denied behind an alias', prompt: 'Alias the passenger email as contact.', query: '{ myBooking { passenger { contact: email } } }', talk: 'The response calls the field contact, but the policy checks the schema name email and refuses it.' },
].map(Object.freeze));
export function presetById(value) { return PRESETS.find((p) => p.id === value || p.prompt === value) || null; }
