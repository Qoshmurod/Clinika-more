import { registerDecorator, ValidationOptions } from 'class-validator';

/**
 * A finite number with at most `places` decimals. Unlike `IsNumber({ maxDecimalPlaces })` it also handles numbers
 * that JavaScript prints in exponent form (1e-7), which make class-validator throw and the API answer 500.
 */
export const hasMaxDecimals = (value: unknown, places: number): boolean => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  return Number(value.toFixed(places)) === value;
};

export function MaxDecimals(places: number, options?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'maxDecimals',
      target: object.constructor,
      propertyName: propertyName as string,
      constraints: [places],
      options: { message: `$property must be a number with at most ${places} decimal places`, ...options },
      validator: { validate: (value: unknown) => hasMaxDecimals(value, places) },
    });
  };
}
