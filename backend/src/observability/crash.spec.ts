import { Logger } from '@nestjs/common';
import { crash } from './crash';

it('logs a crash and then stops the process', async () => {
  const fatal = jest.spyOn(Logger.prototype, 'fatal').mockReturnValue();
  const exit = jest.fn();
  const error = new Error('boom');
  await crash(error, exit);
  expect(fatal).toHaveBeenCalledWith(error);
  expect(exit).toHaveBeenCalledWith(1);
});
