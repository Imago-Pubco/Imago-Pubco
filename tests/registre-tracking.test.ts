import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUpsTrack, trackingUrl } from '../src/modules/registre/tracking.ts';

const at = '2026-12-16T12:00:00.000Z';
const pkg = (activity: object[], deliveryDate: object[] = []) => ({ trackResponse: { shipment: [{ package: [{ trackingNumber: '1Z999', activity, deliveryDate }] }] } });

test('UPS delivered: state, place, time and delivery date', () => {
  const r = parseUpsTrack(
    '1Z999',
    pkg([{ location: { address: { city: 'LAVAL', stateProvince: 'QC', countryCode: 'CA' } }, status: { type: 'D', description: 'Delivered' }, date: '20261215', time: '143005' }], [{ type: 'DEL', date: '20261215' }]),
    at,
  );
  assert.equal(r.state, 'delivered');
  assert.equal(r.label, 'Delivered');
  assert.equal(r.location, 'LAVAL, QC, CA');
  assert.equal(r.eventAt, '2026-12-15T14:30:05');
  assert.equal(r.deliveredAt, '2026-12-15T14:30:05');
  assert.equal(r.eta, undefined);
});

test('UPS in transit and out for delivery, with expected date', () => {
  const transit = parseUpsTrack('1Z999', pkg([{ status: { type: 'I', description: 'Departed from Facility' }, date: '20261216' }], [{ type: 'SDD', date: '20261218' }]), at);
  assert.equal(transit.state, 'in_transit');
  assert.equal(transit.eta, '2026-12-18');
  const out = parseUpsTrack('1Z999', pkg([{ status: { type: 'I', description: 'Out For Delivery Today' } }]), at);
  assert.equal(out.state, 'out_for_delivery');
});

test('UPS exception, label only, and unknown number', () => {
  assert.equal(parseUpsTrack('1Z999', pkg([{ status: { type: 'X', description: 'Receiver not available' } }]), at).state, 'exception');
  assert.equal(parseUpsTrack('1Z999', pkg([{ status: { type: 'M', description: 'Shipper created a label' } }]), at).state, 'label_created');
  const none = parseUpsTrack('1Z000', { trackResponse: { shipment: [{ warnings: [{ code: 'TW0001', message: 'Tracking Information Not Found' }] }] } }, at);
  assert.equal(none.state, 'not_found');
  assert.equal(none.label, 'Tracking Information Not Found');
});

test('tracking links per carrier', () => {
  assert.match(trackingUrl('UPS', ' 1Z 999 ')!, /ups\.com\/track\?.*tracknum=1Z999$/);
  assert.match(trackingUrl('Purolator', '123')!, /purolator\.com/);
  assert.equal(trackingUrl('Transport Pubco', '123'), undefined);
  assert.equal(trackingUrl('UPS', ''), undefined);
});

test('FedEx: delivered, in transit with ETA, unknown number', async () => {
  const { parseFedexTrack } = await import('../src/modules/registre/tracking.ts');
  const at = '2026-12-16T10:00:00Z';
  const delivered = parseFedexTrack('794612345678', {
    output: { completeTrackResults: [{ trackResults: [{
      latestStatusDetail: { code: 'DL', derivedCode: 'DL', statusByLocale: 'Livré', scanLocation: { city: 'LAVAL', stateOrProvinceCode: 'QC', countryCode: 'CA' } },
      dateAndTimes: [{ type: 'ACTUAL_DELIVERY', dateTime: '2026-12-15T13:42:00-05:00' }],
      scanEvents: [{ date: '2026-12-15T13:42:00-05:00', eventDescription: 'Delivered' }],
    }] }] },
  }, at);
  assert.deepEqual([delivered.state, delivered.label, delivered.location, delivered.deliveredAt, delivered.eta], ['delivered', 'Livré', 'LAVAL, QC, CA', '2026-12-15T13:42:00', undefined]);
  const moving = parseFedexTrack('794612345678', {
    output: { completeTrackResults: [{ trackResults: [{ latestStatusDetail: { code: 'IT', statusByLocale: 'En transit' }, dateAndTimes: [{ type: 'ESTIMATED_DELIVERY', dateTime: '2026-12-18T00:00:00-05:00' }] }] }] },
  }, at);
  assert.deepEqual([moving.state, moving.eta], ['in_transit', '2026-12-18']);
  const problem = parseFedexTrack('1', { output: { completeTrackResults: [{ trackResults: [{ latestStatusDetail: { code: 'DE', statusByLocale: 'Exception de livraison' } }] }] } }, at);
  assert.equal(problem.state, 'exception');
  const unknown = parseFedexTrack('1', { output: { completeTrackResults: [{ trackResults: [{ error: { code: 'TRACKING.TRACKINGNUMBER.NOTFOUND', message: 'Tracking number cannot be found.' } }] }] } }, at);
  assert.deepEqual([unknown.state, unknown.label], ['not_found', 'Tracking number cannot be found.']);
});

test('Canpar: SOAP answer with namespaces, latest event first, delivered', async () => {
  const { parseCanparTrack } = await import('../src/modules/registre/tracking.ts');
  const xml = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body>
    <ns:trackByBarcodeV2Response xmlns:ns="http://ws.canparaddons.canpar.com"><ns:return xmlns:ax21="x" xmlns:ax23="y">
      <ax21:error xsi:nil="true" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"/>
      <ax21:result><ax23:barcode>D420352470000000020001</ax23:barcode><ax23:delivered>true</ax23:delivered>
        <ax23:events><ax23:address><ax23:city>MIRABEL</ax23:city><ax23:province>QC</ax23:province></ax23:address><ax23:code_description_fr>Ramassé</ax23:code_description_fr><ax23:local_date_time>20261214 160500</ax23:local_date_time></ax23:events>
        <ax23:events><ax23:address><ax23:city>SHERBROOKE</ax23:city><ax23:province>QC</ax23:province></ax23:address><ax23:code_description_fr>Livré</ax23:code_description_fr><ax23:local_date_time>20261215 112000</ax23:local_date_time></ax23:events>
      </ax21:result></ns:return></ns:trackByBarcodeV2Response></soapenv:Body></soapenv:Envelope>`;
  const r = parseCanparTrack('D420352470000000020001', xml, '2026-12-16T10:00:00Z');
  assert.deepEqual([r.state, r.label, r.location, r.deliveredAt], ['delivered', 'Livré', 'SHERBROOKE, QC', '2026-12-15T11:20:00']);
  const none = parseCanparTrack('D1', '<Envelope><Body><return><error>Barcode not found</error></return></Body></Envelope>');
  assert.deepEqual([none.state, none.label], ['not_found', 'Barcode not found']);
});
