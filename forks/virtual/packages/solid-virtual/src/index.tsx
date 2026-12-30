import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
  observeElementRect,
  observeWindowOffset,
  observeWindowRect,
  windowScroll,
} from '@tanstack/virtual-core'

import {
  createEffect,
  createSignal,
  createStore,
  merge,
  onSettled,
  reconcile,
} from 'solid-js'
import type {
  Key,
  PartialKeys,
  VirtualizerOptions,
} from '@tanstack/virtual-core'

export * from '@tanstack/virtual-core'

function createVirtualizerBase<
  TScrollElement extends Element | Window,
  TItemElement extends Element,
  TKey extends Key = Key,
>(
  options: VirtualizerOptions<TScrollElement, TItemElement, TKey>,
): Virtualizer<TScrollElement, TItemElement, TKey> {
  const resolvedOptions: VirtualizerOptions<
    TScrollElement,
    TItemElement,
    TKey
  > = merge(options)

  const instance = new Virtualizer<TScrollElement, TItemElement, TKey>(
    resolvedOptions,
  )

<<<<<<< 18211fd4a9c0acd31907cd97beec3901d7112f41
  const [virtualItems, setVirtualItems] = createStore(
    instance.getVirtualItems(),
  )
  const [totalSize, setTotalSize] = createSignal(instance.getTotalSize(), {
    // virtual-core drives these bridge signals from its imperative API
    // (resizeItem, measure, scroll handlers), which consumers may call from
    // an owned scope. The write is the adapter's own internal notify bridge,
    // not app state escaping a computation, so opt in to owned writes.
    ownedWrite: true,
  })
=======
  // `reconcile` writes into the objects the store holds, and core returns its
  // cached items, so the store gets copies.
  const copyVirtualItems = () =>
    instance.getVirtualItems().map((item) => ({ ...item }))

  const [virtualItems, setVirtualItems] = createStore(copyVirtualItems())
  const [totalSize, setTotalSize] = createSignal(instance.getTotalSize())
>>>>>>> cb31582a3ae4f2f5e293ef6ead6bdcf9210593b2

  const handler = {
    get(
      target: Virtualizer<TScrollElement, TItemElement, TKey>,
      prop: keyof Virtualizer<TScrollElement, TItemElement, TKey>,
    ) {
      switch (prop) {
        case 'getVirtualItems':
          return () => virtualItems
        case 'getTotalSize':
          return () => totalSize()
        default:
          return Reflect.get(target, prop)
      }
    },
  }

  const virtualizer = new Proxy(instance, handler)
  virtualizer.setOptions(resolvedOptions)

  onSettled(() => {
    const cleanup = virtualizer._didMount()
    virtualizer._willUpdate()
    return cleanup
  })

<<<<<<< 18211fd4a9c0acd31907cd97beec3901d7112f41
  createEffect(
    () => {
      // Compute phase: (re)apply options, tracking every reactive getter
      // read inside `setOptions`. No store/signal writes happen here — those
      // are forbidden inside a reactive scope in v2. The `onChange` callback
      // installed below fires from event/observer context, where writes are
      // legal.
      virtualizer.setOptions(
        merge(resolvedOptions, options, {
          onChange: (
            instance: Virtualizer<TScrollElement, TItemElement, TKey>,
            sync: boolean,
          ) => {
            instance._willUpdate()
            setVirtualItems(reconcile(instance.getVirtualItems(), 'index'))
            setTotalSize(instance.getTotalSize())
            options.onChange?.(instance, sync)
          },
        }),
      )
    },
    () => {
      // Apply phase: run the layout update and push the results into the
      // store/signal. Writes are permitted here.
      virtualizer._willUpdate()
      setVirtualItems(reconcile(instance.getVirtualItems(), 'index'))
      setTotalSize(instance.getTotalSize())
    },
  )
=======
  createComputed(() => {
    virtualizer.setOptions(
      mergeProps(resolvedOptions, options, {
        onChange: (
          instance: Virtualizer<TScrollElement, TItemElement, TKey>,
          sync: boolean,
        ) => {
          instance._willUpdate()
          setVirtualItems(
            reconcile(copyVirtualItems(), {
              key: 'index',
            }),
          )
          setTotalSize(instance.getTotalSize())
          options.onChange?.(instance, sync)
        },
      }),
    )
    virtualizer._willUpdate()
    setVirtualItems(reconcile(copyVirtualItems(), { key: 'index' }))
    setTotalSize(instance.getTotalSize())
  })
>>>>>>> cb31582a3ae4f2f5e293ef6ead6bdcf9210593b2

  return virtualizer
}

export function createVirtualizer<
  TScrollElement extends Element,
  TItemElement extends Element,
  TKey extends Key = Key,
>(
  options: PartialKeys<
    VirtualizerOptions<TScrollElement, TItemElement, TKey>,
    'observeElementRect' | 'observeElementOffset' | 'scrollToFn'
  >,
): Virtualizer<TScrollElement, TItemElement, TKey> {
  return createVirtualizerBase<TScrollElement, TItemElement, TKey>(
    merge(
      {
        observeElementRect: observeElementRect,
        observeElementOffset: observeElementOffset,
        scrollToFn: elementScroll,
      },
      options,
    ),
  )
}

export function createWindowVirtualizer<
  TItemElement extends Element,
  TKey extends Key = Key,
>(
  options: PartialKeys<
    VirtualizerOptions<Window, TItemElement, TKey>,
    | 'getScrollElement'
    | 'observeElementRect'
    | 'observeElementOffset'
    | 'scrollToFn'
  >,
): Virtualizer<Window, TItemElement, TKey> {
  return createVirtualizerBase<Window, TItemElement, TKey>(
    merge(
      {
        getScrollElement: () =>
          typeof document !== 'undefined' ? window : null,
        observeElementRect: observeWindowRect,
        observeElementOffset: observeWindowOffset,
        scrollToFn: windowScroll,
        initialOffset: () =>
          typeof document !== 'undefined'
            ? options.horizontal
              ? window.scrollX * (options.isRtl ? -1 : 1)
              : window.scrollY
            : 0,
      },
      options,
    ),
  )
}
