/* A small review fixture. Logical constraints only, no device timing. */
extern void prepare_frame(void);
extern void submit_producer(void);
extern void publish_ready(void);
extern void wait_ready(void);
extern void consume_frame(void);
extern void record_event(void);
extern void wait_event(void);
extern void enqueue_left(void);
extern void enqueue_right(void);
extern void wait_both(void);
void run_example(void) {
    prepare_frame();
    submit_producer();
    publish_ready();
    wait_ready();
    consume_frame();
    record_event();
    wait_event();
    enqueue_left();
    enqueue_right();
    wait_both();
}
