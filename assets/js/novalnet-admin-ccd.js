/**
 * @category  JS
 * @package   Novalnet
 */
jQuery(function($) {
    const {ajax_url, order_id, nonce} = window.wc_novalnet_admin_ccd_data;
    const payment = $('#_payment_method');
    const options = payment.find('option[value="novalnet_invoice"], option[value="novalnet_guaranteed_invoice"]');
    if (!options.length) {
        return;
    }

    const orderUpdates = new Set([
        'woocommerce_add_order_item', 'woocommerce_remove_order_item',
        'woocommerce_add_order_fee', 'woocommerce_add_order_shipping',
        'woocommerce_add_order_tax', 'woocommerce_remove_order_tax',
        'woocommerce_add_coupon_discount', 'woocommerce_remove_order_coupon',
        'woocommerce_save_order_items', 'woocommerce_calc_line_taxes'
    ]);
    const previousDisabled = new Map();
    let request;
    let updateTimer;
    let evaluation = 0;

    function updatePaymentMethods(hiddenMethods) {
        const selected = payment.val();

        options.each(function() {
            if (hiddenMethods.includes(this.value)) {
                if (!previousDisabled.has(this)) {
                    previousDisabled.set(this, this.disabled);
                }
                this.disabled = true;
                this.setAttribute('data-novalnet-ccd-hidden', '');
            } else if (previousDisabled.has(this)) {
                this.disabled = previousDisabled.get(this);
                this.removeAttribute('data-novalnet-ccd-hidden');
                previousDisabled.delete(this);
            }
        });

        if (hiddenMethods.includes(selected)) {
            payment.val('').trigger('change');
        }
    }

    function scheduleEvaluation() {
        const currentEvaluation = ++evaluation;
        window.clearTimeout(updateTimer);
        if (request) {
            request.abort();
            request = null;
        }

        const country = $('#_billing_country').val();
        const company = ($('#_billing_company').val() || '').trim();
        if (!country || company) {
            updatePaymentMethods([]);
            return;
        }

        updateTimer = window.setTimeout(function() {
            request = $.ajax({
                url: ajax_url,
                type: 'POST',
                dataType: 'json',
                data: {
                    action: 'novalnet_admin_ccd_evaluate',
                    nonce,
                    order_id,
                    billing_country: country,
                    billing_company: company
                }
            }).done(function(response) {
                if (currentEvaluation === evaluation) {
                    const hiddenMethods = response?.success && response.data?.hidden_methods;
                    updatePaymentMethods(Array.isArray(hiddenMethods) ? hiddenMethods : []);
                }
            }).fail(function() {
                if (currentEvaluation === evaluation) {
                    updatePaymentMethods([]);
                }
            });
        }, 200);
    }

    $(document).on('change', '#_billing_country, #_billing_company', scheduleEvaluation);
    $(document).on('ajaxSuccess', function(event, xhr, settings) {
        const data = new URLSearchParams(settings.data || '');
        if (orderUpdates.has(data.get('action')) && data.get('order_id') === String(order_id) &&
            xhr.responseJSON?.success !== false) {
            scheduleEvaluation();
        }
    });
    scheduleEvaluation();
});
