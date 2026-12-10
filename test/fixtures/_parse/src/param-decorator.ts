import { Inject } from './di';

class Api {}

export class Service {
  constructor(@Inject() private api: Api) {}

  name(): string {
    return 'service';
  }
}
