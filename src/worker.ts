import { optimize } from './optimizer';
import { catalogue } from './catalogue';
onmessage = e => postMessage(optimize(e.data.parts, catalogue.filter(p => p.species === e.data.species), e.data.settings));
