export const Dimensions = {
  get(name: string) {
    return name === 'card' ? { width: 320, height: 200 } : { width: 0, height: 0 };
  },
};
