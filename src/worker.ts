import { catalogue } from './catalogue';
import { simulate } from './simulate';
onmessage = e => simulate(e.data.parts, catalogue.filter(p => p.species === e.data.species), e.data.settings,
  (options, done) => postMessage({ options, done }));
