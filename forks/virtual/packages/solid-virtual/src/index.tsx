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
<<<<<<< f2e9b4c5409b1c6b47d76863b3aa8a31b29f3616
import type { PartialKeys, VirtualizerOptions } from '@tanstack/virtual-core'
=======
import { createStore, reconcile } from 'solid-js/store'
import type {
  Key,
  PartialKeys,
  VirtualizerOptions,
} from '@tanstack/virtual-core'
>>>>>>> 580601b06fd6c18310d447c99fe8cf04aaa52ba6

export * from '@tanstack/virtual-core'

function createVirtualizerBase<
  TScrollElement extends Element | Window,
  TItemElement extends Element,
  TKey extends Key = Key,
>(
<<<<<<< f2e9b4c5409b1c6b47d76863b3aa8a31b29f3616
  options: VirtualizerOptions<TScrollElement, TItemElement>,
): Virtualizer<TScrollElement, TItemElement> {
  const resolvedOptions: VirtualizerOptions<TScrollElement, TItemElement> =
    merge(options)
=======
  options: VirtualizerOptions<TScrollElement, TItemElement, TKey>,
): Virtualizer<TScrollElement, TItemElement, TKey> {
  const resolvedOptions: VirtualizerOptions<
    TScrollElement,
    TItemElement,
    TKey
  > = mergeProps(options)
>>>>>>> 580601b06fd6c18310d447c99fe8cf04aaa52ba6

  const instance = new Virtualizer<TScrollElement, TItemElement, TKey>(
    resolvedOptions,
  )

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

<<<<<<< f2e9b4c5409b1c6b47d76863b3aa8a31b29f3616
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
            instance: Virtualizer<TScrollElement, TItemElement>,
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
            reconcile(instance.getVirtualItems(), {
              key: 'index',
            }),
          )
          setTotalSize(instance.getTotalSize())
          options.onChange?.(instance, sync)
        },
      }),
    )
    virtualizer._willUpdate()
    setVirtualItems(reconcile(instance.getVirtualItems(), { key: 'index' }))
    setTotalSize(instance.getTotalSize())
  })
>>>>>>> 580601b06fd6c18310d447c99fe8cf04aaa52ba6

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
<<<<<<< f2e9b4c5409b1c6b47d76863b3aa8a31b29f3616
): Virtualizer<TScrollElement, TItemElement> {
  return createVirtualizerBase<TScrollElement, TItemElement>(
    merge(
=======
): Virtualizer<TScrollElement, TItemElement, TKey> {
  return createVirtualizerBase<TScrollElement, TItemElement, TKey>(
    mergeProps(
>>>>>>> 580601b06fd6c18310d447c99fe8cf04aaa52ba6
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
<<<<<<< f2e9b4c5409b1c6b47d76863b3aa8a31b29f3616
): Virtualizer<Window, TItemElement> {
  return createVirtualizerBase<Window, TItemElement>(
    merge(
=======
): Virtualizer<Window, TItemElement, TKey> {
  return createVirtualizerBase<Window, TItemElement, TKey>(
    mergeProps(
>>>>>>> 580601b06fd6c18310d447c99fe8cf04aaa52ba6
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
