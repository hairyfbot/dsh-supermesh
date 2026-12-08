let access: Promise<unknown> = Promise.resolve()

/** 主编排会话 ID 只有一个键：并发的原子写入在 Windows 上会互相撞 rename，串行化它的读写。 */
export function orchestratorId<T>(operation: () => Promise<T>): Promise<T> {
  const result = access.then(operation, operation)
  access = result.then(() => undefined, () => undefined)
  return result
}
