export function run<T>(action: (arg: T) => Promise<void>, arg: T): void {
  void action(arg);
}
